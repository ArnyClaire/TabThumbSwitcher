using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using TabThumbSwitcher.Services;

namespace TabThumbSwitcher;

public partial class TrayMenuWindow : Window
{
    public event Action? OpenSettingsClicked;
    public event Action? ToggleEnabledClicked;
    public event Action? ToggleAutoStartClicked;
    public event Action? SyncClicked;
    public event Action? ExitClicked;

    public TrayMenuWindow()
    {
        InitializeComponent();
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        IntPtr hwnd = new WindowInteropHelper(this).Handle;

        int exStyle = Win32Interop.GetWindowLong(hwnd, Win32Interop.GWL_EXSTYLE);
        Win32Interop.SetWindowLong(hwnd, Win32Interop.GWL_EXSTYLE, exStyle | Win32Interop.WS_EX_TOOLWINDOW);

        var source = HwndSource.FromHwnd(hwnd);
        if (source?.CompositionTarget is not null)
        {
            source.CompositionTarget.BackgroundColor = Colors.Transparent;
        }

        try
        {
            int dark = 1;
            _ = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));

            int round = Win32Interop.DWMWCP_ROUND;
            _ = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));

            var margins = new Win32Interop.MARGINS { Left = -1, Right = -1, Top = -1, Bottom = -1 };
            _ = Win32Interop.DwmExtendFrameIntoClientArea(hwnd, ref margins);

            int backdrop = Win32Interop.DWMSBT_TRANSIENTWINDOW; // Windows 11 Acrylic flyout
            int hr = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_SYSTEMBACKDROP_TYPE, ref backdrop, sizeof(int));
            if (hr != 0)
            {
                MenuSurface.Background = new SolidColorBrush(System.Windows.Media.Color.FromRgb(36, 36, 38));
            }
        }
        catch
        {
            MenuSurface.Background = new SolidColorBrush(System.Windows.Media.Color.FromRgb(36, 36, 38));
        }
    }

    public void UpdateState(string statusText, bool connected, bool enabled, bool autoStart)
    {
        MenuOpenSettingsText.Text = Loc.Get("TrayOpenSettings");
        MenuEnableText.Text = Loc.Get("TrayEnable");
        MenuAutoStartText.Text = Loc.Get("TrayAutoStart");
        MenuSyncText.Text = Loc.Get("TraySync");
        MenuExitText.Text = Loc.Get("TrayExit");

        StatusSubtitle.Text = statusText;
        StatusDot.Fill = new SolidColorBrush(connected
            ? System.Windows.Media.Color.FromRgb(34, 197, 94)
            : System.Windows.Media.Color.FromRgb(245, 158, 11));
        EnabledCheck.Visibility = enabled ? Visibility.Visible : Visibility.Hidden;
        AutoStartCheck.Visibility = autoStart ? Visibility.Visible : Visibility.Hidden;
    }

    public void ShowAtCursor()
    {
        Win32Interop.GetCursorPos(out var pt);
        var workArea = Win32Interop.GetMonitorWorkAreaFromPoint(pt);

        // Ensure layout is measured cleanly before positioning
        Measure(new System.Windows.Size(Width, double.PositiveInfinity));
        double estW = Width;
        double estH = ActualHeight > 10 ? ActualHeight : DesiredSize.Height;

        var dpi = VisualTreeHelper.GetDpi(this);
        double scaleX = dpi.DpiScaleX > 0 ? dpi.DpiScaleX : 1.0;
        double scaleY = dpi.DpiScaleY > 0 ? dpi.DpiScaleY : 1.0;

        double curX = pt.X / scaleX;
        double curY = pt.Y / scaleY;
        double workL = workArea.Left / scaleX;
        double workT = workArea.Top / scaleY;
        double workR = workArea.Right / scaleX;
        double workB = workArea.Bottom / scaleY;

        PositionClamped(curX, curY, estW, estH, workL, workT, workR, workB);

        Show();
        var hwnd = new WindowInteropHelper(this).Handle;
        Win32Interop.SetForegroundWindow(hwnd);
        Activate();

        // Refine once exact rendered height is known
        Dispatcher.BeginInvoke(() =>
        {
            if (!IsVisible) return;
            PositionClamped(curX, curY, ActualWidth, ActualHeight, workL, workT, workR, workB);
        }, System.Windows.Threading.DispatcherPriority.Loaded);
    }

    private void PositionClamped(double curX, double curY, double w, double h, double workL, double workT, double workR, double workB)
    {
        const double gap = 8;
        // Prefer above cursor if near bottom taskbar; otherwise below cursor
        double x = curX - w / 2.0;
        double y = (curY + h + gap > workB) ? (curY - h - gap) : (curY + gap);

        // If cursor is on taskbar itself (below workB), anchor neatly above workB
        if (curY >= workB)
        {
            y = workB - h - gap;
        }

        x = Math.Clamp(x, workL + gap, Math.Max(workL + gap, workR - w - gap));
        y = Math.Clamp(y, workT + gap, Math.Max(workT + gap, workB - h - gap));

        Left = Math.Round(x);
        Top = Math.Round(y);
    }

    private void Window_Deactivated(object? sender, EventArgs e)
    {
        if (IsVisible) Hide();
    }

    private void Window_KeyDown(object sender, System.Windows.Input.KeyEventArgs e)
    {
        if (e.Key == Key.Escape)
        {
            Hide();
            e.Handled = true;
        }
    }

    private void OpenSettings_Click(object sender, RoutedEventArgs e)
    {
        Hide();
        OpenSettingsClicked?.Invoke();
    }

    private void ToggleEnabled_Click(object sender, RoutedEventArgs e)
    {
        Hide();
        ToggleEnabledClicked?.Invoke();
    }

    private void ToggleAutoStart_Click(object sender, RoutedEventArgs e)
    {
        Hide();
        ToggleAutoStartClicked?.Invoke();
    }

    private void Sync_Click(object sender, RoutedEventArgs e)
    {
        Hide();
        SyncClicked?.Invoke();
    }

    private void Exit_Click(object sender, RoutedEventArgs e)
    {
        Hide();
        ExitClicked?.Invoke();
    }
}
