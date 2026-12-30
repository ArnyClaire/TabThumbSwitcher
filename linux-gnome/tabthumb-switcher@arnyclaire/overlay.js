import Clutter from 'gi://Clutter';
import Cogl from 'gi://Cogl';
import GdkPixbuf from 'gi://GdkPixbuf';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import St from 'gi://St';

import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';

import {getCardDimensions, t} from './loc.js';

export const NavCommand = {
    NEXT: 'next',
    PREVIOUS: 'previous',
    LEFT: 'left',
    RIGHT: 'right',
    UP: 'up',
    DOWN: 'down',
    CLOSE_SELECTED: 'closeSelected',
    CONFIRM: 'confirm',
    CANCEL: 'cancel',
};

function getInitialLetter(domain, title) {
    let s = (domain && domain.trim()) ? domain.trim() : (title || '').trim();
    if (s.toLowerCase().startsWith('www.'))
        s = s.slice(4);
    for (let i = 0; i < s.length; i++) {
        const ch = s[i];
        if (/[a-zA-Z0-9]/.test(ch))
            return ch.toUpperCase();
    }
    return 'T';
}

function applyRoundedCornerAlpha(pixels, width, height, rowstride, radius) {
    if (radius <= 0)
        return;
    const r = Math.min(radius, Math.floor(width / 2), Math.floor(height / 2));
    if (r <= 0)
        return;

    // Anti-aliased quarter-circle coverage on the 4 corners only (4 * r * r pixels)
    for (let dy = 0; dy < r; dy++) {
        for (let dx = 0; dx < r; dx++) {
            const distFromCenter = Math.hypot((r - 0.5) - dx, (r - 0.5) - dy);
            let alphaFactor;
            if (distFromCenter <= r - 0.5) {
                continue;
            } else if (distFromCenter >= r + 0.5) {
                alphaFactor = 0;
            } else {
                alphaFactor = (r + 0.5) - distFromCenter;
            }

            const corners = [
                [dx, dy],
                [width - 1 - dx, dy],
                [dx, height - 1 - dy],
                [width - 1 - dx, height - 1 - dy],
            ];
            for (const [px, py] of corners) {
                const idx = py * rowstride + px * 4 + 3;
                pixels[idx] = Math.round(pixels[idx] * alphaFactor);
            }
        }
    }
}

function buildThumbnailActor(jpegBytes, logicalW, logicalH, scaleFactor) {
    if (!jpegBytes || jpegBytes.length === 0)
        return null;

    try {
        const loader = new GdkPixbuf.PixbufLoader();
        loader.write(jpegBytes);
        loader.close();
        const srcPb = loader.get_pixbuf();
        if (!srcPb)
            return null;

        const srcW = srcPb.get_width();
        const srcH = srcPb.get_height();
        if (srcW <= 0 || srcH <= 0)
            return null;

        const sf = Math.max(1, scaleFactor || 1);
        const dstW = Math.max(1, Math.round(logicalW * sf));
        const dstH = Math.max(1, Math.round(logicalH * sf));

        // UniformToFill, top-aligned horizontally centered (matches OverlayWindow.xaml Stretch="UniformToFill" VerticalAlignment="Top")
        const scale = Math.max(dstW / srcW, dstH / srcH);
        const scaledW = Math.max(dstW, Math.round(srcW * scale));
        const scaledH = Math.max(dstH, Math.round(srcH * scale));

        const scaled = srcPb.scale_simple(scaledW, scaledH, GdkPixbuf.InterpType.BILINEAR);
        if (!scaled)
            return null;

        const cropX = Math.max(0, Math.floor((scaledW - dstW) / 2));
        const rgba = GdkPixbuf.Pixbuf.new(GdkPixbuf.Colorspace.RGB, true, 8, dstW, dstH);
        rgba.fill(0x181818ff);
        scaled.copy_area(cropX, 0, dstW, dstH, rgba, 0, 0);

        const rowstride = rgba.get_rowstride();
        const rawPixels = rgba.get_pixels();
        const pixels = new Uint8Array(rawPixels); // writable copy for rounded-corner AA
        applyRoundedCornerAlpha(pixels, dstW, dstH, rowstride, Math.round(4 * sf));

        const coglContext = global.stage.context.get_backend().get_cogl_context();
        const content = St.ImageContent.new_with_preferred_size(logicalW, logicalH);
        content.set_bytes(
            coglContext,
            GLib.Bytes.new(pixels),
            Cogl.PixelFormat.RGBA_8888,
            dstW,
            dstH,
            rowstride
        );

        return new St.Widget({
            width: logicalW,
            height: logicalH,
            content,
            content_gravity: Clutter.ContentGravity.RESIZE_FILL,
            x_expand: true,
            y_expand: true,
        });
    } catch (err) {
        console.warn(`[tabthumb-switcher] Thumbnail decode failed: ${err?.message ?? err}`);
        return null;
    }
}

export class TabThumbOverlay {
    constructor(extensionPath, callbacks = {}) {
        this._extensionPath = extensionPath;
        this._onCardClicked = callbacks.onCardClicked ?? (() => {});
        this._onCardCloseClicked = callbacks.onCardCloseClicked ?? (() => {});

        this._pinIcon = Gio.icon_new_for_string(`${extensionPath}/assets/pin.svg`);
        this._audibleIcon = Gio.icon_new_for_string(`${extensionPath}/assets/audible.svg`);
        this._closeIcon = Gio.icon_new_for_string(`${extensionPath}/assets/close.svg`);

        this._cardWidth = 228;
        this._cardHeight = 162;
        this._maxColumns = 5;
        this._columns = 5;
        this._langPref = 'auto';

        this._cards = []; // Array<CardModel>
        this._selectedIndex = 0;
        this._mouseArmed = false;
        this._lastMousePos = null;
        this._isVisible = false;

        this._buildUi();
    }

    get container() {
        return this._container;
    }

    get isVisible() {
        return this._isVisible;
    }

    get cardCount() {
        return this._cards.length;
    }

    get selectedCard() {
        return this._selectedIndex >= 0 && this._selectedIndex < this._cards.length
            ? this._cards[this._selectedIndex]
            : null;
    }

    _buildUi() {
        // Full-stage transparent backdrop container (receives modal key & outside-click events)
        this._container = new St.Widget({
            style_class: 'tabthumb-backdrop-container',
            layout_manager: new Clutter.FixedLayout(),
            reactive: true,
            visible: false,
            x: 0,
            y: 0,
        });

        // Root Windows 11 Acrylic-styled panel
        this._panel = new St.BoxLayout({
            style_class: 'tabthumb-panel',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
        });
        this._container.add_child(this._panel);

        // Scrollable card grid area (max 3 rows visible before vertical scroll)
        this._scrollView = new St.ScrollView({
            style_class: 'tabthumb-scroll',
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.AUTOMATIC,
            overlay_scrollbars: true,
            x_expand: true,
            y_expand: false,
        });
        this._panel.add_child(this._scrollView);

        this._rowsBox = new St.BoxLayout({
            style_class: 'tabthumb-grid-rows',
            orientation: Clutter.Orientation.VERTICAL,
            x_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        this._scrollView.set_child(this._rowsBox);

        // Quiet single-line footer caption: selected tab title + muted domain
        this._footerBox = new St.BoxLayout({
            style_class: 'tabthumb-footer',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
        });
        this._footerTitle = new St.Label({
            style_class: 'tabthumb-footer-title',
            y_align: Clutter.ActorAlign.CENTER,
        });
        this._footerTitle.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        this._footerTitle.clutter_text.set_line_wrap(false);

        this._footerDomain = new St.Label({
            style_class: 'tabthumb-footer-domain',
            y_align: Clutter.ActorAlign.CENTER,
            x_expand: true,
        });
        this._footerDomain.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        this._footerDomain.clutter_text.set_line_wrap(false);

        this._footerBox.add_child(this._footerTitle);
        this._footerBox.add_child(this._footerDomain);
        this._panel.add_child(this._footerBox);

        Main.uiGroup.add_child(this._container);
    }

    applySettings({cardSize, maxColumns, language}) {
        const dims = getCardDimensions(cardSize);
        this._cardWidth = dims.width;
        this._cardHeight = dims.height;
        this._maxColumns = Math.max(3, Math.min(6, Number(maxColumns) || 5));
        this._langPref = language || 'auto';
    }

    loadTabs(resolved, maxColumns, initialIndex) {
        this._maxColumns = Math.max(3, Math.min(6, Number(maxColumns) || this._maxColumns));
        this._mouseArmed = false;
        this._lastMousePos = null;

        const tabs = resolved.window.tabs || [];
        this._cards = tabs.map(tab => {
            const thumbBytes = resolved.thumbnails?.get(tab.id) ?? null;
            const favBytes = tab.faviconKey ? (resolved.favicons?.get(tab.faviconKey) ?? null) : null;
            const title = (tab.title && tab.title.trim()) ? tab.title.trim() : 'New Tab';
            const domain = (tab.domain && tab.domain.trim()) ? tab.domain.trim() : '';

            return {
                tabId: tab.id,
                windowId: resolved.window.id,
                title,
                url: tab.url || '',
                domain,
                pinned: !!tab.pinned,
                audible: !!tab.audible,
                thumbBytes,
                favBytes,
                initialLetter: getInitialLetter(domain, title),
                isSelected: false,
                hovered: false,
                actor: null,
                closeBtn: null,
            };
        });

        this._columns = Math.max(1, Math.min(this._maxColumns, this._cards.length));
        this._selectedIndex = this._cards.length > 0
            ? Math.max(0, Math.min(this._cards.length - 1, initialIndex))
            : 0;

        this._rebuildGrid();
    }

    loadSampleTabs(maxColumns) {
        this._maxColumns = Math.max(3, Math.min(6, Number(maxColumns) || this._maxColumns));
        this._mouseArmed = false;
        this._lastMousePos = null;

        const samples = [
            {title: 'GitHub — Dashboard', domain: 'github.com', url: 'https://github.com', pinned: true, audible: false},
            {title: 'Microsoft Edge — TabThumb Switcher', domain: 'microsoft.com', url: 'https://microsoft.com', pinned: false, audible: false},
            {title: 'YouTube — Lo-fi Coding Radio', domain: 'youtube.com', url: 'https://youtube.com', pinned: false, audible: true},
            {title: 'Localhost Dev Server', domain: 'localhost:3000', url: 'http://localhost:3000', pinned: false, audible: false},
            {title: 'Documentation — Reference', domain: 'developer.mozilla.org', url: 'https://developer.mozilla.org', pinned: false, audible: false},
        ];

        this._cards = samples.map((s, i) => ({
            tabId: -(i + 1),
            windowId: -1,
            title: s.title,
            url: s.url,
            domain: s.domain,
            pinned: s.pinned,
            audible: s.audible,
            thumbBytes: null,
            favBytes: null,
            initialLetter: getInitialLetter(s.domain, s.title),
            isSelected: false,
            hovered: false,
            actor: null,
            closeBtn: null,
        }));

        this._columns = Math.max(1, Math.min(this._maxColumns, this._cards.length));
        this._selectedIndex = Math.min(1, this._cards.length - 1);
        this._rebuildGrid();
    }

    _rebuildGrid() {
        this._rowsBox.destroy_all_children();

        const count = this._cards.length;
        if (count === 0)
            return;

        this._columns = Math.max(1, Math.min(this._maxColumns, count));
        const cols = this._columns;
        const rows = Math.ceil(count / cols);
        const scaleFactor = St.ThemeContext.get_for_stage(global.stage).scale_factor || 1;

        const maxVisibleRows = Math.min(3, rows);
        const scrollMaxH = (this._cardHeight + 10) * 3 + 8;
        const gridW = cols * (this._cardWidth + 10);
        const needsScroll = rows > 3;

        this._scrollView.set_style(
            needsScroll
                ? `max-height: ${scrollMaxH}px; height: ${scrollMaxH}px; width: ${gridW + 10}px;`
                : `max-height: ${scrollMaxH}px; width: ${gridW}px;`
        );

        // Cap footer title width to avoid expanding the panel wider than the grid
        const footerTitleMaxW = Math.min(560, Math.max(180, Math.round(gridW * 0.65)));
        this._footerTitle.set_style(`max-width: ${footerTitleMaxW}px;`);
        this._footerBox.set_style(`max-width: ${Math.max(180, gridW - 16)}px;`);

        for (let r = 0; r < rows; r++) {
            const rowBox = new St.BoxLayout({
                style_class: 'tabthumb-grid-row',
                orientation: Clutter.Orientation.HORIZONTAL,
                x_align: Clutter.ActorAlign.CENTER,
                x_expand: true,
            });

            const startIdx = r * cols;
            const endIdx = Math.min(count, startIdx + cols);
            for (let i = startIdx; i < endIdx; i++) {
                const card = this._cards[i];
                const cardActor = this._createCardActor(card, scaleFactor);
                rowBox.add_child(cardActor);
            }

            this._rowsBox.add_child(rowBox);
        }

        this.setSelectedIndex(this._selectedIndex);
    }

    _createCardActor(card, scaleFactor) {
        const cardW = this._cardWidth;
        const cardH = this._cardHeight;
        // Inner viewport dimensions inside card border (2px*2=4px), viewport margins (6px*2=12px) and border (1px*2=2px)
        const vpW = Math.max(40, cardW - 4 - 12 - 2);
        const vpH = Math.max(30, cardH - 4 - 34 - 6 - 2);

        const cardActor = new St.BoxLayout({
            style_class: 'tabthumb-card',
            orientation: Clutter.Orientation.VERTICAL,
            reactive: true,
            track_hover: true,
            width: cardW,
            height: cardH,
        });

        // --- Top Header Strip (34px) ---
        const header = new St.BoxLayout({
            style_class: 'tabthumb-card-header',
            orientation: Clutter.Orientation.HORIZONTAL,
            x_expand: true,
        });

        // Favicon or initial badge
        if (card.favBytes && card.favBytes.length > 0) {
            const favIcon = new St.Icon({
                gicon: Gio.BytesIcon.new(GLib.Bytes.new(card.favBytes)),
                icon_size: 16,
                y_align: Clutter.ActorAlign.CENTER,
            });
            const favWrap = new St.Bin({
                style_class: 'tabthumb-favicon-box',
                y_align: Clutter.ActorAlign.CENTER,
                child: favIcon,
            });
            header.add_child(favWrap);
        } else {
            const initBadge = new St.Bin({
                style_class: 'tabthumb-initial-badge',
                y_align: Clutter.ActorAlign.CENTER,
                x_align: Clutter.ActorAlign.CENTER,
                child: new St.Label({
                    style_class: 'tabthumb-initial-text',
                    text: card.initialLetter,
                    x_align: Clutter.ActorAlign.CENTER,
                    y_align: Clutter.ActorAlign.CENTER,
                }),
            });
            header.add_child(initBadge);
        }

        // Title label
        const titleLabel = new St.Label({
            style_class: 'tabthumb-card-title',
            text: card.title,
            x_expand: true,
            y_align: Clutter.ActorAlign.CENTER,
        });
        titleLabel.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
        titleLabel.clutter_text.set_line_wrap(false);
        header.add_child(titleLabel);

        // Pinned pushpin icon
        if (card.pinned) {
            const pinWrap = new St.Bin({
                style_class: 'tabthumb-indicator-wrap',
                y_align: Clutter.ActorAlign.CENTER,
                x_align: Clutter.ActorAlign.CENTER,
                accessible_name: t(this._langPref, 'TipPinned'),
                child: new St.Icon({
                    gicon: this._pinIcon,
                    icon_size: 14,
                }),
            });
            header.add_child(pinWrap);
        }

        // Audible speaker icon
        if (card.audible) {
            const audWrap = new St.Bin({
                style_class: 'tabthumb-indicator-wrap',
                y_align: Clutter.ActorAlign.CENTER,
                x_align: Clutter.ActorAlign.CENTER,
                accessible_name: t(this._langPref, 'TipAudible'),
                child: new St.Icon({
                    gicon: this._audibleIcon,
                    icon_size: 14,
                }),
            });
            header.add_child(audWrap);
        }

        // Full-height flush Windows 11 close button (38x34), shown only on hover or selection
        const closeBtn = new St.Button({
            style_class: 'tabthumb-close-btn',
            reactive: true,
            can_focus: false,
            visible: false,
            y_align: Clutter.ActorAlign.FILL,
            accessible_name: t(this._langPref, 'TipClose'),
            child: new St.Icon({
                gicon: this._closeIcon,
                icon_size: 11,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            }),
        });
        closeBtn.connect('button-press-event', (_btn, event) => {
            if (event.get_button() === Clutter.BUTTON_PRIMARY) {
                this._onCardCloseClicked(card.tabId);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        header.add_child(closeBtn);

        cardActor.add_child(header);

        // --- Edge-to-Edge Thumbnail Viewport ---
        const viewport = new St.Bin({
            style_class: 'tabthumb-viewport',
            x_expand: true,
            y_expand: true,
            x_align: Clutter.ActorAlign.FILL,
            y_align: Clutter.ActorAlign.FILL,
        });

        const thumbActor = card.thumbBytes
            ? buildThumbnailActor(card.thumbBytes, vpW, vpH, scaleFactor)
            : null;

        if (thumbActor) {
            viewport.set_child(thumbActor);
        } else {
            // Quiet neutral placeholder when no screenshot cached yet
            const ph = new St.BoxLayout({
                style_class: 'tabthumb-placeholder',
                orientation: Clutter.Orientation.VERTICAL,
                x_align: Clutter.ActorAlign.CENTER,
                y_align: Clutter.ActorAlign.CENTER,
            });

            if (card.favBytes && card.favBytes.length > 0) {
                const bigFav = new St.Icon({
                    gicon: Gio.BytesIcon.new(GLib.Bytes.new(card.favBytes)),
                    icon_size: 28,
                    opacity: 224,
                    x_align: Clutter.ActorAlign.CENTER,
                });
                ph.add_child(bigFav);
            } else {
                const bigInit = new St.Bin({
                    style_class: 'tabthumb-placeholder-initial',
                    x_align: Clutter.ActorAlign.CENTER,
                    child: new St.Label({
                        style_class: 'tabthumb-placeholder-initial-text',
                        text: card.initialLetter,
                        x_align: Clutter.ActorAlign.CENTER,
                        y_align: Clutter.ActorAlign.CENTER,
                    }),
                });
                ph.add_child(bigInit);
            }

            if (card.domain) {
                const domLbl = new St.Label({
                    style_class: 'tabthumb-placeholder-domain',
                    text: card.domain,
                    x_align: Clutter.ActorAlign.CENTER,
                });
                domLbl.clutter_text.set_ellipsize(Pango.EllipsizeMode.END);
                domLbl.set_style(`max-width: ${Math.max(80, vpW - 16)}px;`);
                ph.add_child(domLbl);
            }

            viewport.set_child(ph);
        }

        cardActor.add_child(viewport);

        // --- Pointer Interaction (Mouse Arming + Click + Middle-Click Close) ---
        cardActor.connect('enter-event', () => {
            card.hovered = true;
            closeBtn.visible = true;
            if (this._mouseArmed) {
                const idx = this._cards.indexOf(card);
                if (idx >= 0 && idx !== this._selectedIndex)
                    this.setSelectedIndex(idx);
            }
            return Clutter.EVENT_PROPAGATE;
        });

        cardActor.connect('leave-event', () => {
            card.hovered = false;
            closeBtn.visible = card.isSelected;
            return Clutter.EVENT_PROPAGATE;
        });

        cardActor.connect('motion-event', (_actor, event) => {
            const [mx, my] = event.get_coords();
            if (!this._lastMousePos) {
                this._lastMousePos = [mx, my];
                return Clutter.EVENT_PROPAGATE;
            }
            if (!this._mouseArmed) {
                const dx = mx - this._lastMousePos[0];
                const dy = my - this._lastMousePos[1];
                if (dx * dx + dy * dy >= 36)
                    this._mouseArmed = true;
                else
                    return Clutter.EVENT_PROPAGATE;
            }
            const idx = this._cards.indexOf(card);
            if (idx >= 0 && idx !== this._selectedIndex)
                this.setSelectedIndex(idx);
            return Clutter.EVENT_PROPAGATE;
        });

        cardActor.connect('button-press-event', (_actor, event) => {
            const button = event.get_button();
            if (button === Clutter.BUTTON_MIDDLE) {
                this._onCardCloseClicked(card.tabId);
                return Clutter.EVENT_STOP;
            }
            if (button === Clutter.BUTTON_PRIMARY) {
                const idx = this._cards.indexOf(card);
                if (idx >= 0) {
                    this.setSelectedIndex(idx);
                    this._onCardClicked(idx);
                }
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });

        card.actor = cardActor;
        card.closeBtn = closeBtn;
        return cardActor;
    }

    prepareHidden(targetMetaWindow) {
        this._syncContainerGeometry();
        this._positionPanelCentered(targetMetaWindow);
        this._container.opacity = 0;
        this._container.visible = true;
        Main.uiGroup.set_child_above_sibling(this._container, null);
        this._isVisible = false;
    }

    revealNow(targetMetaWindow) {
        this._syncContainerGeometry();
        this._container.visible = true;
        Main.uiGroup.set_child_above_sibling(this._container, null);
        this._positionPanelCentered(targetMetaWindow);
        this._container.remove_all_transitions();
        this._container.opacity = 255;
        this._isVisible = true;
        this._scrollSelectedIntoView();
    }

    hide() {
        this._isVisible = false;
        this._mouseArmed = false;
        this._lastMousePos = null;
        if (this._container) {
            this._container.remove_all_transitions();
            this._container.opacity = 0;
            this._container.visible = false;
        }
    }

    _syncContainerGeometry() {
        this._container.set_position(0, 0);
        this._container.set_size(global.stage.width, global.stage.height);
    }

    _getTargetMonitorIndex(targetMetaWindow) {
        try {
            if (targetMetaWindow) {
                const idx = targetMetaWindow.get_monitor();
                if (idx >= 0 && idx < Main.layoutManager.monitors.length)
                    return idx;
            }
        } catch (_e) {
            // Fall through to pointer monitor
        }

        const [px, py] = global.get_pointer();
        const monitors = Main.layoutManager.monitors || [];
        for (let i = 0; i < monitors.length; i++) {
            const m = monitors[i];
            if (px >= m.x && px < m.x + m.width && py >= m.y && py < m.y + m.height)
                return i;
        }
        return Main.layoutManager.primaryIndex ?? 0;
    }

    _positionPanelCentered(targetMetaWindow) {
        const monIdx = this._getTargetMonitorIndex(targetMetaWindow);
        let wa;
        try {
            wa = Main.layoutManager.getWorkAreaForMonitor(monIdx);
        } catch (_e) {
            wa = Main.layoutManager.monitors[monIdx] ?? Main.layoutManager.primaryMonitor;
        }
        if (!wa)
            return;

        const [, natW] = this._panel.get_preferred_width(-1);
        const [, natH] = this._panel.get_preferred_height(natW);

        const panelW = Math.min(natW, Math.max(240, wa.width - 32));
        const panelH = Math.min(natH, Math.max(180, wa.height - 32));

        const x = Math.round(wa.x + (wa.width - panelW) / 2);
        const y = Math.round(wa.y + (wa.height - panelH) / 2);
        this._panel.set_position(x, y);
    }

    isPointInsidePanel(stageX, stageY) {
        if (!this._panel || !this._isVisible)
            return false;
        const [px, py] = this._panel.get_transformed_position();
        const [pw, ph] = this._panel.get_transformed_size();
        return stageX >= px && stageX <= px + pw && stageY >= py && stageY <= py + ph;
    }

    moveSelection(cmd) {
        const count = this._cards.length;
        if (count === 0)
            return;

        this._mouseArmed = false;
        const cols = Math.max(1, this._columns);
        let next = this._selectedIndex;

        switch (cmd) {
            case NavCommand.NEXT:
            case NavCommand.RIGHT:
                next = (this._selectedIndex + 1) % count;
                break;
            case NavCommand.PREVIOUS:
            case NavCommand.LEFT:
                next = (this._selectedIndex - 1 + count) % count;
                break;
            case NavCommand.DOWN:
                next = (this._selectedIndex + cols < count)
                    ? this._selectedIndex + cols
                    : (this._selectedIndex % cols);
                break;
            case NavCommand.UP:
                if (this._selectedIndex - cols >= 0) {
                    next = this._selectedIndex - cols;
                } else {
                    const col = this._selectedIndex % cols;
                    const lastRowStart = Math.floor((count - 1) / cols) * cols;
                    next = Math.min(count - 1, lastRowStart + col);
                }
                break;
        }

        this.setSelectedIndex(next);
    }

    setSelectedIndex(index) {
        const count = this._cards.length;
        if (count === 0)
            return;

        const clamped = Math.max(0, Math.min(count - 1, index));
        this._selectedIndex = clamped;

        for (let i = 0; i < count; i++) {
            const card = this._cards[i];
            const selected = i === clamped;
            card.isSelected = selected;
            if (card.actor) {
                if (selected)
                    card.actor.add_style_class_name('tabthumb-card-selected');
                else
                    card.actor.remove_style_class_name('tabthumb-card-selected');
            }
            if (card.closeBtn)
                card.closeBtn.visible = selected || card.hovered;
        }

        const sel = this._cards[clamped];
        this._footerTitle.text = sel.title;
        this._footerDomain.text = sel.domain ? `—  ${sel.domain}` : '';
        this._scrollSelectedIntoView();
    }

    _scrollSelectedIntoView() {
        const sel = this.selectedCard;
        if (!sel?.actor || !this._scrollView)
            return;
        try {
            ensureActorVisibleInScrollView(this._scrollView, sel.actor);
        } catch (_e) {
            // Safe fallback if not yet allocated
        }
    }

    removeCardByTabId(tabId, targetMetaWindow) {
        const idx = this._cards.findIndex(c => c.tabId === tabId);
        if (idx < 0)
            return;

        this._cards.splice(idx, 1);
        if (this._cards.length === 0) {
            this.hide();
            return;
        }

        if (this._selectedIndex >= this._cards.length)
            this._selectedIndex = this._cards.length - 1;

        this._rebuildGrid();
        if (this._isVisible)
            this._positionPanelCentered(targetMetaWindow);
    }

    destroy() {
        this.hide();
        this._cards = [];
        if (this._container) {
            try {
                Main.uiGroup.remove_child(this._container);
            } catch (_e) {
                // Ignore
            }
            this._container.destroy();
            this._container = null;
        }
    }
}
