import Adw from 'gi://Adw';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Gtk from 'gi://Gtk';

import {ExtensionPreferences} from 'resource:///org/gnome/Shell/Extensions/js/extensions/prefs.js';

import {t, tf} from './loc.js';

const DBUS_BUS_NAME = 'org.arnyclaire.TabThumbSwitcher';
const DBUS_OBJECT_PATH = '/org/arnyclaire/TabThumbSwitcher';
const DBUS_IFACE_NAME = 'org.arnyclaire.TabThumbSwitcher';

const LANG_VALUES = ['auto', 'en', 'vi'];
const COL_VALUES = [3, 4, 5, 6];
const SIZE_VALUES = ['small', 'medium', 'large'];

export default class TabThumbSwitcherPreferences extends ExtensionPreferences {
    fillPreferencesWindow(window) {
        const settings = this.getSettings();
        window.set_default_size(580, 680);

        let langPref = settings.get_string('language');
        let lastStats = {edgeProfiles: 0, chromeProfiles: 0, totalTabs: 0, totalThumbs: 0};

        const page = new Adw.PreferencesPage();
        window.add(page);

        // --- Status Group ---
        const statusGroup = new Adw.PreferencesGroup();
        page.add(statusGroup);

        const statusRow = new Adw.ActionRow({
            title: t(langPref, 'StatusDisconnectedShort'),
            subtitle: t(langPref, 'StatusWaitingSub'),
        });
        const statusIcon = new Gtk.Image({
            icon_name: 'emblem-important-symbolic',
            pixel_size: 18,
            valign: Gtk.Align.CENTER,
        });
        statusRow.add_prefix(statusIcon);
        statusGroup.add(statusRow);

        // --- General Group ---
        const generalGroup = new Adw.PreferencesGroup({
            title: t(langPref, 'SecGeneral'),
        });
        page.add(generalGroup);

        const enabledRow = new Adw.SwitchRow({
            title: t(langPref, 'OptEnableTitle'),
            subtitle: t(langPref, 'OptEnableDesc'),
        });
        settings.bind('enabled', enabledRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        generalGroup.add(enabledRow);

        const outsideRow = new Adw.SwitchRow({
            title: t(langPref, 'OptOutsideTitle'),
            subtitle: t(langPref, 'OptOutsideDesc'),
        });
        settings.bind('click-outside-to-cancel', outsideRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        generalGroup.add(outsideRow);

        const indicatorRow = new Adw.SwitchRow({
            title: t(langPref, 'OptIndicatorTitle'),
            subtitle: t(langPref, 'OptIndicatorDesc'),
        });
        settings.bind('show-indicator', indicatorRow, 'active', Gio.SettingsBindFlags.DEFAULT);
        generalGroup.add(indicatorRow);

        const langRow = new Adw.ComboRow({
            title: t(langPref, 'OptLangTitle'),
            subtitle: t(langPref, 'OptLangDesc'),
        });
        const langModel = new Gtk.StringList();
        const refreshLangModel = () => {
            while (langModel.get_n_items() > 0)
                langModel.remove(0);
            langModel.append(t(langPref, 'LangAuto'));
            langModel.append(t(langPref, 'LangEn'));
            langModel.append(t(langPref, 'LangVi'));
        };
        refreshLangModel();
        langRow.set_model(langModel);
        let updatingLang = false;
        langRow.set_selected(Math.max(0, LANG_VALUES.indexOf(langPref)));
        generalGroup.add(langRow);

        // --- Delay Group ---
        const delayGroup = new Adw.PreferencesGroup({
            title: t(langPref, 'SecDelay'),
        });
        page.add(delayGroup);

        const delayRow = new Adw.ActionRow({
            title: t(langPref, 'OptDelayTitle'),
            subtitle: t(langPref, 'OptDelayDesc'),
        });

        const delayBox = new Gtk.Box({
            orientation: Gtk.Orientation.VERTICAL,
            spacing: 6,
            valign: Gtk.Align.CENTER,
            width_request: 230,
        });

        const delayHeader = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 8,
        });
        const delayScale = new Gtk.Scale({
            orientation: Gtk.Orientation.HORIZONTAL,
            hexpand: true,
            draw_value: false,
            adjustment: new Gtk.Adjustment({
                lower: 0,
                upper: 400,
                step_increment: 10,
                page_increment: 50,
                value: settings.get_int('quick-tap-delay-ms'),
            }),
        });
        const delayValLabel = new Gtk.Label({
            width_chars: 11,
            xalign: 1,
        });
        delayHeader.append(delayScale);
        delayHeader.append(delayValLabel);
        delayBox.append(delayHeader);

        const presetRow = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 4,
            homogeneous: true,
        });
        const presetDefs = [
            {val: 0, label: '0 ms'},
            {val: 120, label: '120 ms'},
            {val: 200, label: '200 ms'},
            {val: 300, label: '300 ms'},
        ];
        for (const p of presetDefs) {
            const btn = new Gtk.Button({label: p.label});
            btn.add_css_class('flat');
            btn.connect('clicked', () => delayScale.set_value(p.val));
            presetRow.append(btn);
        }
        delayBox.append(presetRow);
        delayRow.add_suffix(delayBox);
        delayGroup.add(delayRow);

        const updateDelayReadout = val => {
            const rounded = Math.round(val / 10) * 10;
            delayValLabel.set_label(
                rounded === 0 ? t(langPref, 'DelayZero') : tf(langPref, 'DelayMs', rounded)
            );
        };
        updateDelayReadout(settings.get_int('quick-tap-delay-ms'));

        delayScale.connect('value-changed', () => {
            const rounded = Math.max(0, Math.min(400, Math.round(delayScale.get_value() / 10) * 10));
            updateDelayReadout(rounded);
            if (settings.get_int('quick-tap-delay-ms') !== rounded)
                settings.set_int('quick-tap-delay-ms', rounded);
        });

        // --- Layout Group ---
        const layoutGroup = new Adw.PreferencesGroup({
            title: t(langPref, 'SecLayout'),
        });
        page.add(layoutGroup);

        const colsRow = new Adw.ComboRow({
            title: t(langPref, 'OptColsTitle'),
            subtitle: t(langPref, 'OptColsDesc'),
            model: Gtk.StringList.new(COL_VALUES.map(String)),
        });
        colsRow.set_selected(Math.max(0, COL_VALUES.indexOf(settings.get_int('max-columns'))));
        colsRow.connect('notify::selected', () => {
            const val = COL_VALUES[colsRow.get_selected()] ?? 5;
            if (settings.get_int('max-columns') !== val)
                settings.set_int('max-columns', val);
        });
        layoutGroup.add(colsRow);

        const sizeRow = new Adw.ComboRow({
            title: t(langPref, 'OptCardSizeTitle'),
            subtitle: t(langPref, 'OptCardSizeDesc'),
        });
        const sizeModel = new Gtk.StringList();
        const refreshSizeModel = () => {
            while (sizeModel.get_n_items() > 0)
                sizeModel.remove(0);
            sizeModel.append(t(langPref, 'SizeSmall'));
            sizeModel.append(t(langPref, 'SizeMedium'));
            sizeModel.append(t(langPref, 'SizeLarge'));
        };
        refreshSizeModel();
        sizeRow.set_model(sizeModel);
        let updatingSize = false;
        sizeRow.set_selected(Math.max(0, SIZE_VALUES.indexOf(settings.get_string('card-size'))));
        sizeRow.connect('notify::selected', () => {
            if (updatingSize)
                return;
            const val = SIZE_VALUES[sizeRow.get_selected()] ?? 'medium';
            if (settings.get_string('card-size') !== val)
                settings.set_string('card-size', val);
        });
        layoutGroup.add(sizeRow);

        // --- Actions Group ---
        const actionsGroup = new Adw.PreferencesGroup({
            title: t(langPref, 'SecActions'),
        });
        page.add(actionsGroup);

        const actionsRow = new Adw.PreferencesRow({
            activatable: false,
            selectable: false,
        });
        const actionsBox = new Gtk.Box({
            orientation: Gtk.Orientation.HORIZONTAL,
            spacing: 10,
            margin_top: 10,
            margin_bottom: 10,
            halign: Gtk.Align.CENTER,
        });

        const previewBtn = new Gtk.Button({label: t(langPref, 'BtnPreview')});
        previewBtn.add_css_class('suggested-action');
        previewBtn.connect('clicked', () => callDbusMethod('ShowPreview'));

        const syncBtn = new Gtk.Button({label: t(langPref, 'BtnSync')});
        syncBtn.connect('clicked', () => {
            callDbusMethod('RequestSync');
            fetchStats();
        });

        actionsBox.append(previewBtn);
        actionsBox.append(syncBtn);
        actionsRow.set_child(actionsBox);
        actionsGroup.add(actionsRow);

        // --- Live Stats & Localization ---
        const renderStats = () => {
            const {edgeProfiles, chromeProfiles, totalTabs, totalThumbs} = lastStats;
            const total = edgeProfiles + chromeProfiles;
            if (total === 0) {
                statusIcon.set_from_icon_name('emblem-important-symbolic');
                statusRow.set_title(t(langPref, 'StatusDisconnectedShort'));
                statusRow.set_subtitle(t(langPref, 'StatusWaitingSub'));
            } else {
                statusIcon.set_from_icon_name('emblem-ok-symbolic');
                const parts = [];
                if (edgeProfiles > 0) parts.push(`${edgeProfiles} Edge`);
                if (chromeProfiles > 0) parts.push(`${chromeProfiles} Chrome`);
                statusRow.set_title(parts.join(' · '));
                statusRow.set_subtitle(tf(langPref, 'StatsTracking', totalTabs, totalThumbs));
            }
        };

        const applyLocalization = () => {
            generalGroup.set_title(t(langPref, 'SecGeneral'));
            enabledRow.set_title(t(langPref, 'OptEnableTitle'));
            enabledRow.set_subtitle(t(langPref, 'OptEnableDesc'));
            outsideRow.set_title(t(langPref, 'OptOutsideTitle'));
            outsideRow.set_subtitle(t(langPref, 'OptOutsideDesc'));
            indicatorRow.set_title(t(langPref, 'OptIndicatorTitle'));
            indicatorRow.set_subtitle(t(langPref, 'OptIndicatorDesc'));
            langRow.set_title(t(langPref, 'OptLangTitle'));
            langRow.set_subtitle(t(langPref, 'OptLangDesc'));

            updatingLang = true;
            const curLangIdx = Math.max(0, LANG_VALUES.indexOf(langPref));
            refreshLangModel();
            langRow.set_selected(curLangIdx);
            updatingLang = false;

            delayGroup.set_title(t(langPref, 'SecDelay'));
            delayRow.set_title(t(langPref, 'OptDelayTitle'));
            delayRow.set_subtitle(t(langPref, 'OptDelayDesc'));
            updateDelayReadout(settings.get_int('quick-tap-delay-ms'));

            layoutGroup.set_title(t(langPref, 'SecLayout'));
            colsRow.set_title(t(langPref, 'OptColsTitle'));
            colsRow.set_subtitle(t(langPref, 'OptColsDesc'));
            sizeRow.set_title(t(langPref, 'OptCardSizeTitle'));
            sizeRow.set_subtitle(t(langPref, 'OptCardSizeDesc'));

            updatingSize = true;
            const curSizeIdx = Math.max(0, SIZE_VALUES.indexOf(settings.get_string('card-size')));
            refreshSizeModel();
            sizeRow.set_selected(curSizeIdx);
            updatingSize = false;

            actionsGroup.set_title(t(langPref, 'SecActions'));
            previewBtn.set_label(t(langPref, 'BtnPreview'));
            syncBtn.set_label(t(langPref, 'BtnSync'));
            renderStats();
        };

        langRow.connect('notify::selected', () => {
            if (updatingLang)
                return;
            const val = LANG_VALUES[langRow.get_selected()] ?? 'auto';
            if (val !== langPref) {
                langPref = val;
                settings.set_string('language', val);
                applyLocalization();
            }
        });

        const callDbusMethod = methodName => {
            Gio.DBus.session.call(
                DBUS_BUS_NAME,
                DBUS_OBJECT_PATH,
                DBUS_IFACE_NAME,
                methodName,
                null,
                null,
                Gio.DBusCallFlags.NONE,
                2000,
                null,
                null
            );
        };

        const fetchStats = () => {
            Gio.DBus.session.call(
                DBUS_BUS_NAME,
                DBUS_OBJECT_PATH,
                DBUS_IFACE_NAME,
                'GetStats',
                null,
                new GLib.VariantType('(iiii)'),
                Gio.DBusCallFlags.NONE,
                2000,
                null,
                (conn, res) => {
                    try {
                        const out = conn.call_finish(res);
                        const [edgeProfiles, chromeProfiles, totalTabs, totalThumbs] = out.deep_unpack();
                        lastStats = {edgeProfiles, chromeProfiles, totalTabs, totalThumbs};
                        renderStats();
                    } catch (_e) {
                        // Extension may not be active yet
                    }
                }
            );
        };

        const signalSubId = Gio.DBus.session.signal_subscribe(
            DBUS_BUS_NAME,
            DBUS_IFACE_NAME,
            'StatsChanged',
            DBUS_OBJECT_PATH,
            null,
            Gio.DBusSignalFlags.NONE,
            () => fetchStats()
        );

        window.connect('close-request', () => {
            if (signalSubId)
                Gio.DBus.session.signal_unsubscribe(signalSubId);
            return false;
        });

        fetchStats();
    }
}
