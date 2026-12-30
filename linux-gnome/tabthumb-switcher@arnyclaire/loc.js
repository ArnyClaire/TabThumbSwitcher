import GLib from 'gi://GLib';

const EN = {
    // Status
    StatusDisconnectedShort: 'Disconnected',
    StatusDisconnectedTray: 'No browser connected',
    StatusWaitingSub: 'Waiting for extension connection from Edge or Chrome...',
    StatusConnectedPrefix: 'Connected: {0}',
    StatsTracking: 'Tracking {0} tabs · {1} cached thumbnails',

    // Sections
    SecGeneral: 'General',
    SecDelay: 'Thumbnail grid delay',
    SecLayout: 'Grid layout',
    SecActions: 'Actions',

    // General settings
    OptEnableTitle: 'Enable Ctrl + Tab switcher',
    OptEnableDesc: 'Active in Microsoft Edge and Google Chrome with the extension',
    OptOutsideTitle: 'Click outside to cancel',
    OptOutsideDesc: 'Clicking outside the grid closes it without switching tabs',
    OptIndicatorTitle: 'Show panel indicator',
    OptIndicatorDesc: 'Display a status icon and quick menu in the taskbar tray',
    OptLangTitle: 'Language',
    OptLangDesc: 'Auto follows system display language',
    LangAuto: 'Auto',
    LangEn: 'English',
    LangVi: 'Tiếng Việt',

    // Delay settings
    OptDelayTitle: 'Popup delay before showing grid',
    OptDelayDesc: 'Quick taps shorter than this swap your 2 latest tabs with zero flicker (0 ms = show immediately)',
    DelayZero: '0 ms (instant)',
    DelayMs: '{0} ms',
    PresetZero: '0 ms · Instant',
    PresetDefault: '120 ms · Default',
    Preset200: '200 ms',
    Preset300: '300 ms',

    // Layout settings
    OptColsTitle: 'Maximum columns per row',
    OptColsDesc: 'Automatically shrinks when fewer tabs are open',
    OptCardSizeTitle: 'Thumbnail card size',
    OptCardSizeDesc: 'Adjust the size of each preview card',
    SizeSmall: 'Compact',
    SizeMedium: 'Medium',
    SizeLarge: 'Large',

    // Footer buttons
    BtnPreview: 'Preview overlay',
    BtnSync: 'Sync tabs',

    // Tray menu
    TrayOpenSettings: 'Open Settings...',
    TrayEnable: 'Enable Ctrl + Tab',
    TrayPreview: 'Preview overlay',
    TraySync: 'Sync tab list',

    // Overlay tooltips
    TipPinned: 'Pinned tab',
    TipAudible: 'Playing audio',
    TipClose: 'Close tab (Del)',
};

const VI = {
    // Status
    StatusDisconnectedShort: 'Chưa kết nối',
    StatusDisconnectedTray: 'Chưa kết nối trình duyệt nào',
    StatusWaitingSub: 'Đang chờ kết nối từ extension trên Edge hoặc Chrome...',
    StatusConnectedPrefix: 'Đã kết nối: {0}',
    StatsTracking: 'Đang theo dõi {0} tab · {1} ảnh thumbnail trong bộ nhớ đệm',

    // Sections
    SecGeneral: 'Hoạt động',
    SecDelay: 'Độ trễ hiển thị khung thumbnail',
    SecLayout: 'Bố cục lưới',
    SecActions: 'Thao tác nhanh',

    // General settings
    OptEnableTitle: 'Bật bắt phím Ctrl + Tab',
    OptEnableDesc: 'Tự động kích hoạt trên Microsoft Edge và Google Chrome đã cài extension',
    OptOutsideTitle: 'Nhấn ra ngoài để hủy',
    OptOutsideDesc: 'Click chuột vào vùng bên ngoài lưới sẽ đóng khung xem trước mà không đổi tab',
    OptIndicatorTitle: 'Hiện biểu tượng ở thanh tác vụ',
    OptIndicatorDesc: 'Hiển thị trạng thái kết nối và menu nhanh trên khay hệ thống',
    OptLangTitle: 'Ngôn ngữ',
    OptLangDesc: 'Tự động theo ngôn ngữ hệ thống',
    LangAuto: 'Tự động',
    LangEn: 'English',
    LangVi: 'Tiếng Việt',

    // Delay settings
    OptDelayTitle: 'Thời gian chờ trước khi hiện lưới',
    OptDelayDesc: 'Bấm nhanh hơn mốc này sẽ đảo ngay 2 tab gần nhất không nháy popup (0 ms = hiện ngay)',
    DelayZero: '0 ms (ngay)',
    DelayMs: '{0} ms',
    PresetZero: '0 ms · Hiện ngay',
    PresetDefault: '120 ms · Mặc định',
    Preset200: '200 ms',
    Preset300: '300 ms',

    // Layout settings
    OptColsTitle: 'Số cột tối đa mỗi hàng',
    OptColsDesc: 'Tự động thu gọn nếu cửa sổ có ít tab hơn',
    OptCardSizeTitle: 'Kích thước thẻ thumbnail',
    OptCardSizeDesc: 'Điều chỉnh độ lớn mỗi thẻ xem trước',
    SizeSmall: 'Gọn',
    SizeMedium: 'Vừa',
    SizeLarge: 'Lớn',

    // Footer buttons
    BtnPreview: 'Xem thử giao diện',
    BtnSync: 'Đồng bộ tab',

    // Tray menu
    TrayOpenSettings: 'Mở cài đặt...',
    TrayEnable: 'Bật bắt phím Ctrl + Tab',
    TrayPreview: 'Xem thử giao diện',
    TraySync: 'Đồng bộ lại danh sách tab',

    // Overlay tooltips
    TipPinned: 'Tab đã ghim',
    TipAudible: 'Đang phát âm thanh',
    TipClose: 'Đóng tab (Del)',
};

export function resolveLanguage(pref) {
    if (pref === 'en' || pref === 'vi')
        return pref;

    try {
        const langs = GLib.get_language_names();
        for (const l of langs) {
            if (!l) continue;
            const lower = l.toLowerCase();
            if (lower.startsWith('vi'))
                return 'vi';
            if (lower.startsWith('en'))
                return 'en';
        }
    } catch (_e) {
        // Fallback to en
    }
    return 'en';
}

export function t(langPref, key) {
    const lang = resolveLanguage(langPref);
    const dict = lang === 'vi' ? VI : EN;
    return dict[key] ?? EN[key] ?? key;
}

export function tf(langPref, key, ...args) {
    let str = t(langPref, key);
    for (let i = 0; i < args.length; i++)
        str = str.replace(`{${i}}`, String(args[i]));
    return str;
}

export function getCardDimensions(cardSize) {
    switch (cardSize) {
        case 'small':
            return {width: 196, height: 140};
        case 'large':
            return {width: 264, height: 186};
        default:
            return {width: 228, height: 162};
    }
}
