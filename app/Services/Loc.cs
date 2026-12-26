using System.Globalization;

namespace TabThumbSwitcher.Services;

public static class Loc
{
    private static string _langPref = "auto";

    public static string CurrentLang => ResolveLanguage(_langPref);

    public static void SetLanguage(string? pref)
    {
        _langPref = pref is "en" or "vi" ? pref : "auto";
    }

    private static string ResolveLanguage(string pref)
    {
        if (pref == "en" || pref == "vi") return pref;
        return CultureInfo.CurrentUICulture.TwoLetterISOLanguageName.Equals("vi", StringComparison.OrdinalIgnoreCase)
            ? "vi"
            : "en";
    }

    public static string Get(string key)
    {
        var dict = CurrentLang == "vi" ? Vi : En;
        return dict.TryGetValue(key, out string? val) ? val : (En.TryGetValue(key, out string? fb) ? fb : key);
    }

    public static string Format(string key, params object[] args) =>
        string.Format(CultureInfo.InvariantCulture, Get(key), args);

    private static readonly Dictionary<string, string> En = new()
    {
        // Status
        ["StatusDisconnectedShort"] = "Disconnected",
        ["StatusDisconnectedTray"] = "No browser connected",
        ["StatusWaitingSub"] = "Waiting for extension connection from Edge or Chrome...",
        ["StatusConnectedPrefix"] = "Connected: {0}",
        ["StatsTracking"] = "Tracking {0} tabs · {1} cached thumbnails",

        // Sections
        ["SecGeneral"] = "General",
        ["SecDelay"] = "Thumbnail grid delay",
        ["SecLayout"] = "Grid layout",

        // General settings
        ["OptEnableTitle"] = "Enable Ctrl + Tab switcher",
        ["OptEnableDesc"] = "Active in Microsoft Edge and Google Chrome with the extension",
        ["OptOutsideTitle"] = "Click outside to cancel",
        ["OptOutsideDesc"] = "Clicking outside the grid closes it without switching tabs",
        ["OptAutoStartTitle"] = "Start with Windows",
        ["OptAutoStartDesc"] = "Run silently in the system tray when Windows starts",
        ["OptLangTitle"] = "Language",
        ["OptLangDesc"] = "Auto follows Windows display language",
        ["LangAuto"] = "Auto",
        ["LangEn"] = "English",
        ["LangVi"] = "Tiếng Việt",

        // Delay settings
        ["OptDelayTitle"] = "Popup delay before showing grid",
        ["OptDelayDesc"] = "Quick taps shorter than this swap your 2 latest tabs with zero flicker (0 ms = show immediately)",
        ["DelayZero"] = "0 ms (instant)",
        ["DelayMs"] = "{0} ms",
        ["PresetZero"] = "0 ms · Instant",
        ["PresetDefault"] = "120 ms · Default",
        ["Preset200"] = "200 ms",
        ["Preset300"] = "300 ms",

        // Layout settings
        ["OptColsTitle"] = "Maximum columns per row",
        ["OptColsDesc"] = "Automatically shrinks when fewer tabs are open",
        ["OptCardSizeTitle"] = "Thumbnail card size",
        ["OptCardSizeDesc"] = "Adjust the size of each preview card",
        ["SizeSmall"] = "Compact",
        ["SizeMedium"] = "Medium",
        ["SizeLarge"] = "Large",

        // Footer buttons
        ["BtnPreview"] = "Preview overlay",
        ["BtnSync"] = "Sync tabs",
        ["BtnExitApp"] = "Exit app",

        // Tray menu
        ["TrayOpenSettings"] = "Open Settings...",
        ["TrayEnable"] = "Enable Ctrl + Tab",
        ["TrayAutoStart"] = "Start with Windows",
        ["TraySync"] = "Sync tab list",
        ["TrayExit"] = "Exit",

        // Overlay tooltips
        ["TipPinned"] = "Pinned tab",
        ["TipAudible"] = "Playing audio",
        ["TipClose"] = "Close tab (Del)",
    };

    private static readonly Dictionary<string, string> Vi = new()
    {
        // Status
        ["StatusDisconnectedShort"] = "Chưa kết nối",
        ["StatusDisconnectedTray"] = "Chưa kết nối trình duyệt nào",
        ["StatusWaitingSub"] = "Đang chờ kết nối từ extension trên Edge hoặc Chrome...",
        ["StatusConnectedPrefix"] = "Đã kết nối: {0}",
        ["StatsTracking"] = "Đang theo dõi {0} tab · {1} ảnh thumbnail trong bộ nhớ đệm",

        // Sections
        ["SecGeneral"] = "Hoạt động",
        ["SecDelay"] = "Độ trễ hiển thị khung thumbnail",
        ["SecLayout"] = "Bố cục lưới",

        // General settings
        ["OptEnableTitle"] = "Bật bắt phím Ctrl + Tab",
        ["OptEnableDesc"] = "Tự động kích hoạt trên Microsoft Edge và Google Chrome đã cài extension",
        ["OptOutsideTitle"] = "Nhấn ra ngoài để hủy",
        ["OptOutsideDesc"] = "Click chuột vào vùng bên ngoài lưới sẽ đóng khung xem trước mà không đổi tab",
        ["OptAutoStartTitle"] = "Khởi động cùng Windows",
        ["OptAutoStartDesc"] = "Tự chạy ngầm ở khay hệ thống mỗi khi bật máy",
        ["OptLangTitle"] = "Ngôn ngữ",
        ["OptLangDesc"] = "Tự động theo ngôn ngữ Windows",
        ["LangAuto"] = "Tự động",
        ["LangEn"] = "English",
        ["LangVi"] = "Tiếng Việt",

        // Delay settings
        ["OptDelayTitle"] = "Thời gian chờ trước khi hiện lưới",
        ["OptDelayDesc"] = "Bấm nhanh hơn mốc này sẽ đảo ngay 2 tab gần nhất không nháy popup (0 ms = hiện ngay)",
        ["DelayZero"] = "0 ms (ngay)",
        ["DelayMs"] = "{0} ms",
        ["PresetZero"] = "0 ms · Hiện ngay",
        ["PresetDefault"] = "120 ms · Mặc định",
        ["Preset200"] = "200 ms",
        ["Preset300"] = "300 ms",

        // Layout settings
        ["OptColsTitle"] = "Số cột tối đa mỗi hàng",
        ["OptColsDesc"] = "Tự động thu gọn nếu cửa sổ có ít tab hơn",
        ["OptCardSizeTitle"] = "Kích thước thẻ thumbnail",
        ["OptCardSizeDesc"] = "Điều chỉnh độ lớn mỗi thẻ xem trước",
        ["SizeSmall"] = "Gọn",
        ["SizeMedium"] = "Vừa",
        ["SizeLarge"] = "Lớn",

        // Footer buttons
        ["BtnPreview"] = "Xem thử giao diện",
        ["BtnSync"] = "Đồng bộ tab",
        ["BtnExitApp"] = "Thoát ứng dụng",

        // Tray menu
        ["TrayOpenSettings"] = "Mở cài đặt...",
        ["TrayEnable"] = "Bật bắt phím Ctrl + Tab",
        ["TrayAutoStart"] = "Khởi động cùng Windows",
        ["TraySync"] = "Đồng bộ lại danh sách tab",
        ["TrayExit"] = "Thoát",

        // Overlay tooltips
        ["TipPinned"] = "Tab đã ghim",
        ["TipAudible"] = "Đang phát âm thanh",
        ["TipClose"] = "Đóng tab (Del)",
    };
}
