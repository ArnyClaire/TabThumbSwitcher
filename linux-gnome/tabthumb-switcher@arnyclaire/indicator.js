import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GObject from 'gi://GObject';
import St from 'gi://St';

import * as PanelMenu from 'resource:///org/gnome/shell/ui/panelMenu.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';

import {t, tf} from './loc.js';

export const TabThumbIndicator = GObject.registerClass(
class TabThumbIndicator extends PanelMenu.Button {
    _init(extensionPath, callbacks) {
        super._init(0.5, 'TabThumb Switcher', false);

        this._callbacks = callbacks;
        this._langPref = 'auto';
        this._stats = {edgeProfiles: 0, chromeProfiles: 0, totalTabs: 0, totalThumbs: 0};
        this._enabled = true;
        this._updatingSwitch = false;

        // Compact tray icon + live connection status dot
        const box = new St.BoxLayout({
            style_class: 'tabthumb-tray-box',
            orientation: Clutter.Orientation.HORIZONTAL,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._icon = new St.Icon({
            gicon: Gio.icon_new_for_string(`${extensionPath}/assets/tray-icon.svg`),
            icon_size: 16,
            y_align: Clutter.ActorAlign.CENTER,
        });

        this._statusDot = new St.Widget({
            style_class: 'tabthumb-tray-dot tabthumb-tray-dot-disconnected',
            y_align: Clutter.ActorAlign.CENTER,
        });

        box.add_child(this._icon);
        box.add_child(this._statusDot);
        this.add_child(box);

        this._buildMenu();
    }

    _buildMenu() {
        // Header status item (matches TrayMenuWindow.xaml)
        const headerItem = new PopupMenu.PopupBaseMenuItem({
            reactive: false,
            can_focus: false,
        });

        const headerRow = new St.BoxLayout({
            style_class: 'tabthumb-menu-header',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
        });

        this._menuDot = new St.Widget({
            style_class: 'tabthumb-tray-dot tabthumb-tray-dot-disconnected',
            y_align: Clutter.ActorAlign.CENTER,
        });

        const textCol = new St.BoxLayout({
            orientation: Clutter.Orientation.VERTICAL,
            x_expand: true,
        });

        this._menuTitle = new St.Label({
            style_class: 'tabthumb-menu-title',
            text: 'TabThumb Switcher',
        });

        this._menuSubtitle = new St.Label({
            style_class: 'tabthumb-menu-subtitle',
            text: t(this._langPref, 'StatusDisconnectedTray'),
        });

        this._menuDetail = new St.Label({
            style_class: 'tabthumb-menu-subtitle',
            text: '',
            visible: false,
        });

        textCol.add_child(this._menuTitle);
        textCol.add_child(this._menuSubtitle);
        textCol.add_child(this._menuDetail);

        headerRow.add_child(this._menuDot);
        headerRow.add_child(textCol);
        headerItem.add_child(headerRow);
        this.menu.addMenuItem(headerItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._openSettingsItem = new PopupMenu.PopupMenuItem(t(this._langPref, 'TrayOpenSettings'));
        this._openSettingsItem.connect('activate', () => {
            this._callbacks.onOpenSettings?.();
        });
        this.menu.addMenuItem(this._openSettingsItem);

        this.menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());

        this._enableSwitch = new PopupMenu.PopupSwitchMenuItem(t(this._langPref, 'TrayEnable'), true);
        this._enableSwitch.connect('toggled', (_item, state) => {
            if (this._updatingSwitch)
                return;
            this._callbacks.onToggleEnabled?.(state);
        });
        this.menu.addMenuItem(this._enableSwitch);

        this._previewItem = new PopupMenu.PopupMenuItem(t(this._langPref, 'TrayPreview'));
        this._previewItem.connect('activate', () => {
            this._callbacks.onPreview?.();
        });
        this.menu.addMenuItem(this._previewItem);

        this._syncItem = new PopupMenu.PopupMenuItem(t(this._langPref, 'TraySync'));
        this._syncItem.connect('activate', () => {
            this._callbacks.onSync?.();
        });
        this.menu.addMenuItem(this._syncItem);
    }

    updateState({stats, enabled, language}) {
        if (stats)
            this._stats = stats;
        if (typeof enabled === 'boolean')
            this._enabled = enabled;
        if (language)
            this._langPref = language;

        const {edgeProfiles, chromeProfiles, totalTabs, totalThumbs} = this._stats;
        const connected = (edgeProfiles + chromeProfiles) > 0;

        for (const dot of [this._statusDot, this._menuDot]) {
            if (connected) {
                dot.remove_style_class_name('tabthumb-tray-dot-disconnected');
                dot.add_style_class_name('tabthumb-tray-dot-connected');
            } else {
                dot.remove_style_class_name('tabthumb-tray-dot-connected');
                dot.add_style_class_name('tabthumb-tray-dot-disconnected');
            }
        }

        if (!connected) {
            this._menuSubtitle.text = t(this._langPref, 'StatusDisconnectedTray');
            this._menuDetail.visible = false;
        } else {
            const parts = [];
            if (edgeProfiles > 0) parts.push(`${edgeProfiles} Edge`);
            if (chromeProfiles > 0) parts.push(`${chromeProfiles} Chrome`);
            this._menuSubtitle.text = tf(this._langPref, 'StatusConnectedPrefix', parts.join(', '));
            this._menuDetail.text = tf(this._langPref, 'StatsTracking', totalTabs, totalThumbs);
            this._menuDetail.visible = true;
        }

        this._openSettingsItem.label.text = t(this._langPref, 'TrayOpenSettings');
        this._enableSwitch.label.text = t(this._langPref, 'TrayEnable');
        this._previewItem.label.text = t(this._langPref, 'TrayPreview');
        this._syncItem.label.text = t(this._langPref, 'TraySync');

        this._updatingSwitch = true;
        this._enableSwitch.setToggleState(this._enabled);
        this._updatingSwitch = false;
    }
});
