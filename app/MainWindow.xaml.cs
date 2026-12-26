using System.ComponentModel;
using System.Reflection;
using System.Windows;
using System.Windows.Controls;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using TabThumbSwitcher.Services;

namespace TabThumbSwitcher;

public partial class MainWindow : Window
{
    private readonly AppSettings _settings;
    private bool _loading;

    public event Action? SettingsChanged;
    public event Action? PreviewRequested;
    public event Action? SyncRequested;
    public event Action? ExitRequested;

    public MainWindow(AppSettings settings)
    {
        _settings = settings;
        InitializeComponent();
        TryLoadWindowIcon();
        SyncControlsFromSettings();
    }

    private void TryLoadWindowIcon()
    {
        try
        {
            var asm = Assembly.GetExecutingAssembly();
            string? resName = asm.GetManifestResourceNames().FirstOrDefault(n => n.EndsWith("app.ico", StringComparison.OrdinalIgnoreCase));
            if (resName is not null)
            {
                using var stream = asm.GetManifestResourceStream(resName);
                if (stream is not null)
                {
                    Icon = BitmapFrame.Create(stream, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
                }
            }
        }
        catch { }
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        IntPtr hwnd = new WindowInteropHelper(this).Handle;
        var source = HwndSource.FromHwnd(hwnd);
        if (source?.CompositionTarget is not null)
        {
            source.CompositionTarget.BackgroundColor = Colors.Transparent;
        }

        try
        {
            int dark = 1;
            _ = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));

            var margins = new Win32Interop.MARGINS { Left = -1, Right = -1, Top = -1, Bottom = -1 };
            _ = Win32Interop.DwmExtendFrameIntoClientArea(hwnd, ref margins);

            int mica = Win32Interop.DWMSBT_MAINWINDOW; // Windows 11 Mica
            int hr = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_SYSTEMBACKDROP_TYPE, ref mica, sizeof(int));
            if (hr == 0)
            {
                WindowSurface.Background = System.Windows.Media.Brushes.Transparent;
            }
            else
            {
                WindowSurface.Background = new SolidColorBrush(System.Windows.Media.Color.FromRgb(32, 32, 32));
            }
        }
        catch
        {
            WindowSurface.Background = new SolidColorBrush(System.Windows.Media.Color.FromRgb(32, 32, 32));
        }
    }

    protected override void OnClosing(CancelEventArgs e)
    {
        // Hide to system tray instead of terminating background switcher
        e.Cancel = true;
        Hide();
    }

    public void SyncControlsFromSettings()
    {
        _loading = true;
        try
        {
            EnabledToggle.IsChecked = _settings.Enabled;
            ClickOutsideToggle.IsChecked = _settings.ClickOutsideToCancel;
            AutoStartToggle.IsChecked = AppSettings.IsAutoStartEnabled();

            int delay = Math.Clamp(_settings.QuickTapDelayMs, 0, 400);
            DelaySlider.Value = delay;
            DelayValueText.Text = delay == 0 ? "0 ms (ngay)" : $"{delay} ms";

            switch (Math.Clamp(_settings.MaxColumns, 3, 6))
            {
                case 3: Col3Radio.IsChecked = true; break;
                case 4: Col4Radio.IsChecked = true; break;
                case 6: Col6Radio.IsChecked = true; break;
                default: Col5Radio.IsChecked = true; break;
            }

            switch (_settings.CardSize)
            {
                case "small": SizeSmallRadio.IsChecked = true; break;
                case "large": SizeLargeRadio.IsChecked = true; break;
                default: SizeMediumRadio.IsChecked = true; break;
            }
        }
        finally
        {
            _loading = false;
        }
    }

    public void UpdateConnectionStats(int edgeProfiles, int chromeProfiles, int totalTabs, int totalThumbs)
    {
        int totalProfiles = edgeProfiles + chromeProfiles;
        if (totalProfiles == 0)
        {
            StatusDot.Fill = new SolidColorBrush(System.Windows.Media.Color.FromRgb(245, 158, 11));
            StatusLabel.Text = "Chưa kết nối";
            StatsSubtitle.Text = "Đang chờ kết nối từ extension trên Edge hoặc Chrome...";
            return;
        }

        StatusDot.Fill = new SolidColorBrush(System.Windows.Media.Color.FromRgb(34, 197, 94));
        var parts = new List<string>();
        if (edgeProfiles > 0) parts.Add($"{edgeProfiles} Edge");
        if (chromeProfiles > 0) parts.Add($"{chromeProfiles} Chrome");
        StatusLabel.Text = string.Join(" · ", parts);
        StatsSubtitle.Text = $"Đang theo dõi {totalTabs} tab · {totalThumbs} ảnh thumbnail trong bộ nhớ đệm";
    }

    private void EnabledToggle_Changed(object sender, RoutedEventArgs e)
    {
        if (_loading) return;
        _settings.Enabled = EnabledToggle.IsChecked == true;
        _settings.Save();
        SettingsChanged?.Invoke();
    }

    private void ClickOutsideToggle_Changed(object sender, RoutedEventArgs e)
    {
        if (_loading) return;
        _settings.ClickOutsideToCancel = ClickOutsideToggle.IsChecked == true;
        _settings.Save();
        SettingsChanged?.Invoke();
    }

    private void AutoStartToggle_Changed(object sender, RoutedEventArgs e)
    {
        if (_loading) return;
        AppSettings.SetAutoStart(AutoStartToggle.IsChecked == true);
        SettingsChanged?.Invoke();
    }

    private void DelaySlider_ValueChanged(object sender, RoutedPropertyChangedEventArgs<double> e)
    {
        int val = (int)Math.Round(DelaySlider.Value / 10.0) * 10;
        if (DelayValueText is not null)
        {
            DelayValueText.Text = val == 0 ? "0 ms (ngay)" : $"{val} ms";
        }
        if (_loading) return;
        _settings.QuickTapDelayMs = val;
        _settings.Save();
        SettingsChanged?.Invoke();
    }

    private void DelayPreset_Click(object sender, RoutedEventArgs e)
    {
        if (sender is System.Windows.Controls.Button { Tag: string s } && int.TryParse(s, out int val))
        {
            DelaySlider.Value = val;
        }
    }

    private void Cols_Checked(object sender, RoutedEventArgs e)
    {
        if (_loading) return;
        if (sender is System.Windows.Controls.RadioButton { Tag: string s } && int.TryParse(s, out int cols))
        {
            _settings.MaxColumns = cols;
            _settings.Save();
            SettingsChanged?.Invoke();
        }
    }

    private void CardSize_Checked(object sender, RoutedEventArgs e)
    {
        if (_loading) return;
        if (sender is System.Windows.Controls.RadioButton { Tag: string size })
        {
            _settings.CardSize = size;
            _settings.Save();
            SettingsChanged?.Invoke();
        }
    }

    private void PreviewBtn_Click(object sender, RoutedEventArgs e) => PreviewRequested?.Invoke();
    private void SyncBtn_Click(object sender, RoutedEventArgs e) => SyncRequested?.Invoke();
    private void ExitBtn_Click(object sender, RoutedEventArgs e) => ExitRequested?.Invoke();
}
