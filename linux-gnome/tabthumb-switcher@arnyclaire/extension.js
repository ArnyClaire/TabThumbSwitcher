import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';

import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

import {BrowserHubServer, detectBrowserFromMetaWindow} from './hubServer.js';
import {TabThumbIndicator} from './indicator.js';
import {NavCommand, TabThumbOverlay} from './overlay.js';

const DBUS_BUS_NAME = 'org.arnyclaire.TabThumbSwitcher';
const DBUS_OBJECT_PATH = '/org/arnyclaire/TabThumbSwitcher';
const TAB_REPEAT_THROTTLE_MS = 105;
const CTRL_WATCHDOG_MS = 80;

const DBUS_INTERFACE_XML = `
<node>
  <interface name="org.arnyclaire.TabThumbSwitcher">
    <method name="GetStats">
      <arg type="i" direction="out" name="edge_profiles"/>
      <arg type="i" direction="out" name="chrome_profiles"/>
      <arg type="i" direction="out" name="total_tabs"/>
      <arg type="i" direction="out" name="total_thumbs"/>
    </method>
    <method name="GetGrabState">
      <arg type="b" direction="out" name="grabbed"/>
      <arg type="s" direction="out" name="active_browser"/>
    </method>
    <method name="ShowPreview"/>
    <method name="RequestSync"/>
    <signal name="StatsChanged"/>
  </interface>
</node>`;

export default class TabThumbSwitcherExtension extends Extension {
    enable() {
        this._settings = this.getSettings();

        // Active session state
        this._sessionActive = false;
        this._overlayShown = false;
        this._previewMode = false;
        this._activeSessionTarget = null;
        this._sessionWindow = null;
        this._grab = null;
        this._capturedEventId = 0;
        this._showDelayId = 0;
        this._ctrlWatchdogId = 0;
        this._tabHeld = false;
        this._lastTabAdvanceMs = 0;

        // Dynamic accelerator grab state
        this._ctrlTabAction = Meta.KeyBindingAction.NONE;
        this._ctrlShiftTabAction = Meta.KeyBindingAction.NONE;
        this._grabbed = false;

        this._hub = new BrowserHubServer({
            onClientsChanged: () => this._onHubUpdated(),
            onThumbnailUpdated: () => this._onHubUpdated(),
        });
        this._hub.start();

        this._overlay = new TabThumbOverlay(this.path, {
            onCardClicked: () => {
                if (this._previewMode)
                    this._cancelSession();
                else
                    this._confirmSession();
            },
            onCardCloseClicked: tabId => {
                if (this._previewMode) {
                    this._overlay.removeCardByTabId(tabId, this._sessionWindow);
                    if (this._overlay.cardCount === 0)
                        this._cancelSession();
                } else {
                    this._closeTabFromSession(tabId);
                }
            },
        });
        this._syncSettingsToOverlay();

        // Listen to settings changes
        this._settingsSignalId = this._settings.connect('changed', (_s, key) => {
            this._syncSettingsToOverlay();
            if (key === 'show-indicator')
                this._syncIndicatorVisibility();
            this._updateIndicator();
            this._updateGrabs();
        });

        // Listen to active window focus changes to grab/ungrab Ctrl+Tab dynamically
        this._focusWindowId = global.display.connect('notify::focus-window', () => {
            this._updateGrabs();
        });

        // Listen to grabbed accelerator triggers
        this._accelActivatedId = global.display.connect(
            'accelerator-activated',
            (_display, action, _device, _timestamp) => {
                if (action === Meta.KeyBindingAction.NONE)
                    return;
                if (action === this._ctrlTabAction) {
                    this._onAcceleratorTriggered(false);
                } else if (action === this._ctrlShiftTabAction) {
                    this._onAcceleratorTriggered(true);
                }
            }
        );

        // Panel tray indicator (optional via settings)
        this._indicator = null;
        this._syncIndicatorVisibility();

        // D-Bus service for prefs window live stats, preview, and sync
        this._dbusImpl = Gio.DBusExportedObject.wrapJSObject(DBUS_INTERFACE_XML, this);
        this._dbusImpl.export(Gio.DBus.session, DBUS_OBJECT_PATH);
        this._busOwnerId = Gio.bus_own_name(
            Gio.BusType.SESSION,
            DBUS_BUS_NAME,
            Gio.BusNameOwnerFlags.REPLACE,
            null,
            null,
            null
        );

        this._updateIndicator();
        this._updateGrabs();
    }

    disable() {
        this._endSessionCleanup();
        this._ungrabAccelerators();

        if (this._busOwnerId) {
            Gio.bus_unown_name(this._busOwnerId);
            this._busOwnerId = 0;
        }
        if (this._dbusImpl) {
            this._dbusImpl.unexport();
            this._dbusImpl = null;
        }

        if (this._accelActivatedId) {
            global.display.disconnect(this._accelActivatedId);
            this._accelActivatedId = 0;
        }
        if (this._focusWindowId) {
            global.display.disconnect(this._focusWindowId);
            this._focusWindowId = 0;
        }
        if (this._settingsSignalId && this._settings) {
            this._settings.disconnect(this._settingsSignalId);
            this._settingsSignalId = 0;
        }

        if (this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }

        if (this._overlay) {
            this._overlay.destroy();
            this._overlay = null;
        }

        if (this._hub) {
            this._hub.destroy();
            this._hub = null;
        }

        this._settings = null;
    }

    // -----------------------------------------------------------------------
    // D-Bus methods (called by prefs.js / CLI)
    // -----------------------------------------------------------------------

    GetStats() {
        if (!this._hub)
            return [0, 0, 0, 0];
        const s = this._hub.getDetailedStats();
        return [s.edgeProfiles, s.chromeProfiles, s.totalTabs, s.totalThumbs];
    }

    GetGrabState() {
        const browser = detectBrowserFromMetaWindow(global.display.focus_window) ?? '';
        return [this._grabbed, browser];
    }

    ShowPreview() {
        this._showPreviewOverlay();
    }

    RequestSync() {
        this._hub?.requestSyncAll();
    }

    // -----------------------------------------------------------------------
    // Settings & Tray Indicator
    // -----------------------------------------------------------------------

    _syncSettingsToOverlay() {
        if (!this._overlay || !this._settings)
            return;
        this._overlay.applySettings({
            cardSize: this._settings.get_string('card-size'),
            maxColumns: this._settings.get_int('max-columns'),
            language: this._settings.get_string('language'),
        });
    }

    _syncIndicatorVisibility() {
        const want = this._settings?.get_boolean('show-indicator') ?? true;
        if (want && !this._indicator) {
            this._indicator = new TabThumbIndicator(this.path, {
                onOpenSettings: () => this.openPreferences(),
                onToggleEnabled: enabled => this._settings?.set_boolean('enabled', enabled),
                onPreview: () => this._showPreviewOverlay(),
                onSync: () => this._hub?.requestSyncAll(),
            });
            Main.panel.addToStatusArea(this.uuid, this._indicator);
            this._updateIndicator();
        } else if (!want && this._indicator) {
            this._indicator.destroy();
            this._indicator = null;
        }
    }

    _updateIndicator() {
        if (!this._indicator || !this._hub || !this._settings)
            return;
        this._indicator.updateState({
            stats: this._hub.getDetailedStats(),
            enabled: this._settings.get_boolean('enabled'),
            language: this._settings.get_string('language'),
        });
    }

    _onHubUpdated() {
        this._updateIndicator();
        this._updateGrabs();
        try {
            this._dbusImpl?.emit_signal('StatsChanged', null);
        } catch (_e) {
            // Ignore if D-Bus not ready
        }
    }

    // -----------------------------------------------------------------------
    // Dynamic Ctrl+Tab Grabbing (strictly scoped to active Edge / Chrome)
    // -----------------------------------------------------------------------

    _canInterceptFocusedWindow() {
        if (!this._settings?.get_boolean('enabled') || !this._hub)
            return false;
        const focusWin = global.display.focus_window;
        if (!focusWin)
            return false;
        const resolved = this._hub.resolveActiveWindow(focusWin);
        return resolved !== null && resolved.window.tabs.length >= 2;
    }

    _updateGrabs() {
        if (this._sessionActive)
            return;

        const shouldGrab = this._canInterceptFocusedWindow();
        if (shouldGrab && !this._grabbed)
            this._grabAccelerators();
        else if (!shouldGrab && this._grabbed)
            this._ungrabAccelerators();
    }

    _grabAccelerators() {
        if (this._grabbed)
            return;

        const nextAction = global.display.grab_accelerator('<Control>Tab', Meta.KeyBindingFlags.NONE);
        if (nextAction !== Meta.KeyBindingAction.NONE) {
            const name = Meta.external_binding_name_for_action(nextAction);
            Main.wm.allowKeybinding(name, Shell.ActionMode.NORMAL);
            this._ctrlTabAction = nextAction;
        }

        let prevAction = global.display.grab_accelerator('<Control><Shift>Tab', Meta.KeyBindingFlags.NONE);
        if (prevAction === Meta.KeyBindingAction.NONE)
            prevAction = global.display.grab_accelerator('<Control>ISO_Left_Tab', Meta.KeyBindingFlags.NONE);
        if (prevAction !== Meta.KeyBindingAction.NONE) {
            const name = Meta.external_binding_name_for_action(prevAction);
            Main.wm.allowKeybinding(name, Shell.ActionMode.NORMAL);
            this._ctrlShiftTabAction = prevAction;
        }

        this._grabbed = (this._ctrlTabAction !== Meta.KeyBindingAction.NONE) ||
                        (this._ctrlShiftTabAction !== Meta.KeyBindingAction.NONE);
    }

    _ungrabAccelerators() {
        if (this._ctrlTabAction !== Meta.KeyBindingAction.NONE) {
            try {
                const name = Meta.external_binding_name_for_action(this._ctrlTabAction);
                Main.wm.allowKeybinding(name, Shell.ActionMode.NONE);
                global.display.ungrab_accelerator(this._ctrlTabAction);
            } catch (_e) {
                // Ignore
            }
            this._ctrlTabAction = Meta.KeyBindingAction.NONE;
        }

        if (this._ctrlShiftTabAction !== Meta.KeyBindingAction.NONE) {
            try {
                const name = Meta.external_binding_name_for_action(this._ctrlShiftTabAction);
                Main.wm.allowKeybinding(name, Shell.ActionMode.NONE);
                global.display.ungrab_accelerator(this._ctrlShiftTabAction);
            } catch (_e) {
                // Ignore
            }
            this._ctrlShiftTabAction = Meta.KeyBindingAction.NONE;
        }

        this._grabbed = false;
    }

    // -----------------------------------------------------------------------
    // Switcher Session Lifecycle (exact match to Windows App.xaml.cs)
    // -----------------------------------------------------------------------

    _onAcceleratorTriggered(reverse) {
        if (this._sessionActive) {
            this._handleNavigation(reverse ? NavCommand.PREVIOUS : NavCommand.NEXT);
            return;
        }
        if (!this._settings?.get_boolean('enabled') || !this._hub || !this._overlay)
            return;

        const focusWin = global.display.focus_window;
        if (!focusWin)
            return;

        const resolved = this._hub.resolveActiveWindow(focusWin);
        if (!resolved || resolved.window.tabs.length < 2)
            return;

        this._startSession(focusWin, resolved, reverse);
    }

    _startSession(focusWin, resolved, reverse) {
        this._syncSettingsToOverlay();

        const maxCols = this._settings.get_int('max-columns');
        const initialIdx = reverse ? resolved.window.tabs.length - 1 : 1;

        this._sessionActive = true;
        this._previewMode = false;
        this._overlayShown = false;
        this._activeSessionTarget = resolved;
        this._sessionWindow = focusWin;
        this._tabHeld = true;
        this._lastTabAdvanceMs = GLib.get_monotonic_time() / 1000;

        this._overlay.loadTabs(resolved, maxCols, initialIdx);
        this._overlay.prepareHidden(focusWin);

        if (!this._acquireModal()) {
            this._endSessionCleanup();
            return;
        }

        // Fast-tap edge case: Ctrl was already released before modal grab completed -> instant swap!
        const [, , mods] = global.get_pointer();
        if ((mods & Clutter.ModifierType.CONTROL_MASK) === 0) {
            this._confirmSession();
            return;
        }

        this._startCtrlWatchdog();

        const delayMs = Math.max(0, Math.min(400, this._settings.get_int('quick-tap-delay-ms')));
        if (delayMs <= 0) {
            this._showOverlayNow();
        } else {
            this._clearShowDelay();
            this._showDelayId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, delayMs, () => {
                this._showDelayId = 0;
                if (this._sessionActive && !this._overlayShown)
                    this._showOverlayNow();
                return GLib.SOURCE_REMOVE;
            });
        }
    }

    _showPreviewOverlay() {
        if (!this._overlay || !this._hub || !this._settings)
            return;

        this._cancelSession();
        this._syncSettingsToOverlay();

        const maxCols = this._settings.get_int('max-columns');
        const live = this._hub.getBestWindowForPreview();
        if (live) {
            const initIdx = live.window.tabs.length > 1 ? 1 : 0;
            this._overlay.loadTabs(live, maxCols, initIdx);
        } else {
            this._overlay.loadSampleTabs(maxCols);
        }

        this._sessionActive = true;
        this._previewMode = true;
        this._overlayShown = false;
        this._activeSessionTarget = null;
        this._sessionWindow = global.display.focus_window;

        this._overlay.prepareHidden(this._sessionWindow);
        if (!this._acquireModal()) {
            this._endSessionCleanup();
            return;
        }

        this._showOverlayNow();
    }

    _acquireModal() {
        try {
            this._grab = Main.pushModal(this._overlay.container, {
                actionMode: Shell.ActionMode.POPUP,
            });
        } catch (err) {
            console.error(`[tabthumb-switcher] pushModal failed: ${err?.message ?? err}`);
            return false;
        }

        this._capturedEventId = this._overlay.container.connect('captured-event', (_actor, event) => {
            return this._onCapturedEvent(event);
        });
        return true;
    }

    _showOverlayNow() {
        if (!this._sessionActive || !this._overlay || this._overlayShown)
            return;
        this._overlayShown = true;
        this._overlay.revealNow(this._sessionWindow);
    }

    _startCtrlWatchdog() {
        this._clearCtrlWatchdog();
        this._ctrlWatchdogId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, CTRL_WATCHDOG_MS, () => {
            if (!this._sessionActive || this._previewMode) {
                this._ctrlWatchdogId = 0;
                return GLib.SOURCE_REMOVE;
            }
            const [, , mods] = global.get_pointer();
            if ((mods & Clutter.ModifierType.CONTROL_MASK) === 0) {
                this._ctrlWatchdogId = 0;
                this._confirmSession();
                return GLib.SOURCE_REMOVE;
            }
            return GLib.SOURCE_CONTINUE;
        });
    }

    _onCapturedEvent(event) {
        if (!this._sessionActive)
            return Clutter.EVENT_PROPAGATE;

        const type = event.type();

        if (type === Clutter.EventType.KEY_RELEASE) {
            const keysym = event.get_key_symbol();
            if (keysym === Clutter.KEY_Tab || keysym === Clutter.KEY_ISO_Left_Tab) {
                this._tabHeld = false;
                return Clutter.EVENT_STOP;
            }

            if (!this._previewMode) {
                if (keysym === Clutter.KEY_Control_L || keysym === Clutter.KEY_Control_R) {
                    this._tabHeld = false;
                    this._confirmSession();
                    return Clutter.EVENT_STOP;
                }
                const [, , mods] = global.get_pointer();
                if ((mods & Clutter.ModifierType.CONTROL_MASK) === 0) {
                    this._tabHeld = false;
                    this._confirmSession();
                    return Clutter.EVENT_STOP;
                }
            }
            return Clutter.EVENT_STOP;
        }

        if (type === Clutter.EventType.KEY_PRESS) {
            const keysym = event.get_key_symbol();
            const state = event.get_state();

            if (keysym === Clutter.KEY_Tab || keysym === Clutter.KEY_ISO_Left_Tab) {
                const nowMs = GLib.get_monotonic_time() / 1000;
                if (this._tabHeld && (nowMs - this._lastTabAdvanceMs) < TAB_REPEAT_THROTTLE_MS)
                    return Clutter.EVENT_STOP;

                this._tabHeld = true;
                this._lastTabAdvanceMs = nowMs;
                const isShift = keysym === Clutter.KEY_ISO_Left_Tab ||
                                !!(state & Clutter.ModifierType.SHIFT_MASK);
                this._handleNavigation(isShift ? NavCommand.PREVIOUS : NavCommand.NEXT);
                return Clutter.EVENT_STOP;
            }

            switch (keysym) {
                case Clutter.KEY_Escape:
                    this._handleNavigation(NavCommand.CANCEL);
                    return Clutter.EVENT_STOP;
                case Clutter.KEY_Left:
                    this._handleNavigation(NavCommand.LEFT);
                    return Clutter.EVENT_STOP;
                case Clutter.KEY_Right:
                    this._handleNavigation(NavCommand.RIGHT);
                    return Clutter.EVENT_STOP;
                case Clutter.KEY_Up:
                    this._handleNavigation(NavCommand.UP);
                    return Clutter.EVENT_STOP;
                case Clutter.KEY_Down:
                    this._handleNavigation(NavCommand.DOWN);
                    return Clutter.EVENT_STOP;
                case Clutter.KEY_Delete:
                case Clutter.KEY_KP_Delete:
                case Clutter.KEY_w:
                case Clutter.KEY_W:
                    this._handleNavigation(NavCommand.CLOSE_SELECTED);
                    return Clutter.EVENT_STOP;
                case Clutter.KEY_Return:
                case Clutter.KEY_KP_Enter:
                case Clutter.KEY_ISO_Enter:
                    this._handleNavigation(NavCommand.CONFIRM);
                    return Clutter.EVENT_STOP;
                default:
                    return Clutter.EVENT_STOP;
            }
        }

        if (type === Clutter.EventType.BUTTON_PRESS) {
            if (!this._overlayShown)
                return Clutter.EVENT_STOP;

            const [ex, ey] = event.get_coords();
            if (!this._overlay.isPointInsidePanel(ex, ey)) {
                const clickOutside = this._settings?.get_boolean('click-outside-to-cancel') ?? true;
                if (clickOutside || this._previewMode)
                    this._cancelSession();
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        }

        return Clutter.EVENT_PROPAGATE;
    }

    _handleNavigation(cmd) {
        if (!this._sessionActive || !this._overlay)
            return;

        switch (cmd) {
            case NavCommand.CANCEL:
                this._cancelSession();
                return;

            case NavCommand.CONFIRM:
                if (this._previewMode)
                    this._cancelSession();
                else
                    this._confirmSession();
                return;

            case NavCommand.CLOSE_SELECTED: {
                const card = this._overlay.selectedCard;
                if (card) {
                    if (this._previewMode) {
                        this._overlay.removeCardByTabId(card.tabId, this._sessionWindow);
                        if (this._overlay.cardCount === 0)
                            this._cancelSession();
                    } else {
                        this._closeTabFromSession(card.tabId);
                    }
                }
                return;
            }

            default:
                if (!this._overlayShown) {
                    this._clearShowDelay();
                    this._showOverlayNow();
                }
                this._overlay.moveSelection(cmd);
                break;
        }
    }

    _closeTabFromSession(tabId) {
        if (!this._hub || !this._overlay || !this._activeSessionTarget)
            return;
        this._hub.sendCloseTab(this._activeSessionTarget.clientId, tabId);
        this._overlay.removeCardByTabId(tabId, this._sessionWindow);
        if (this._overlay.cardCount === 0)
            this._cancelSession();
    }

    _confirmSession() {
        if (!this._sessionActive)
            return;

        const target = this._activeSessionTarget;
        const selected = this._overlay?.selectedCard ?? null;
        const wasPreview = this._previewMode;

        this._endSessionCleanup();

        if (!wasPreview && this._hub && target && selected)
            this._hub.sendActivateTab(target.clientId, selected.windowId, selected.tabId);
    }

    _cancelSession() {
        if (!this._sessionActive)
            return;
        this._endSessionCleanup();
    }

    _clearShowDelay() {
        if (this._showDelayId) {
            GLib.source_remove(this._showDelayId);
            this._showDelayId = 0;
        }
    }

    _clearCtrlWatchdog() {
        if (this._ctrlWatchdogId) {
            GLib.source_remove(this._ctrlWatchdogId);
            this._ctrlWatchdogId = 0;
        }
    }

    _endSessionCleanup() {
        this._sessionActive = false;
        this._overlayShown = false;
        this._previewMode = false;
        this._activeSessionTarget = null;
        this._sessionWindow = null;
        this._tabHeld = false;

        this._clearShowDelay();
        this._clearCtrlWatchdog();

        if (this._capturedEventId && this._overlay?.container) {
            this._overlay.container.disconnect(this._capturedEventId);
            this._capturedEventId = 0;
        }

        if (this._grab) {
            try {
                Main.popModal(this._grab);
            } catch (_e) {
                // Ignore if already popped
            }
            this._grab = null;
        }

        this._overlay?.hide();
        this._updateGrabs();
    }
}
