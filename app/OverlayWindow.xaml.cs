using System.Collections.ObjectModel;
using System.IO;
using System.Windows;
using System.Windows.Input;
using System.Windows.Interop;
using System.Windows.Media;
using System.Windows.Media.Imaging;
using TabThumbSwitcher.Models;
using TabThumbSwitcher.Services;

namespace TabThumbSwitcher;

public partial class OverlayWindow : Window
{
    public static readonly DependencyProperty ColumnsProperty =
        DependencyProperty.Register(nameof(Columns), typeof(int), typeof(OverlayWindow), new PropertyMetadata(4));

    public static readonly DependencyProperty CardWidthProperty =
        DependencyProperty.Register(nameof(CardWidth), typeof(double), typeof(OverlayWindow), new PropertyMetadata(228.0));

    public static readonly DependencyProperty CardHeightProperty =
        DependencyProperty.Register(nameof(CardHeight), typeof(double), typeof(OverlayWindow), new PropertyMetadata(162.0));

    public static readonly DependencyProperty ScrollMaxHeightProperty =
        DependencyProperty.Register(nameof(ScrollMaxHeight), typeof(double), typeof(OverlayWindow), new PropertyMetadata(524.0));

    public static readonly DependencyProperty PinnedToolTipProperty =
        DependencyProperty.Register(nameof(PinnedToolTip), typeof(string), typeof(OverlayWindow), new PropertyMetadata("Pinned tab"));

    public static readonly DependencyProperty AudibleToolTipProperty =
        DependencyProperty.Register(nameof(AudibleToolTip), typeof(string), typeof(OverlayWindow), new PropertyMetadata("Playing audio"));

    public static readonly DependencyProperty CloseToolTipProperty =
        DependencyProperty.Register(nameof(CloseToolTip), typeof(string), typeof(OverlayWindow), new PropertyMetadata("Close tab (Del)"));

    public string PinnedToolTip { get => (string)GetValue(PinnedToolTipProperty); set => SetValue(PinnedToolTipProperty, value); }
    public string AudibleToolTip { get => (string)GetValue(AudibleToolTipProperty); set => SetValue(AudibleToolTipProperty, value); }
    public string CloseToolTip { get => (string)GetValue(CloseToolTipProperty); set => SetValue(CloseToolTipProperty, value); }

    public void ApplyLocalization()
    {
        PinnedToolTip = Loc.Get("TipPinned");
        AudibleToolTip = Loc.Get("TipAudible");
        CloseToolTip = Loc.Get("TipClose");
    }

    public int Columns
    {
        get => (int)GetValue(ColumnsProperty);
        set => SetValue(ColumnsProperty, value);
    }

    public double CardWidth
    {
        get => (double)GetValue(CardWidthProperty);
        set => SetValue(CardWidthProperty, value);
    }

    public double CardHeight
    {
        get => (double)GetValue(CardHeightProperty);
        set => SetValue(CardHeightProperty, value);
    }

    public double ScrollMaxHeight
    {
        get => (double)GetValue(ScrollMaxHeightProperty);
        set => SetValue(ScrollMaxHeightProperty, value);
    }

    public IntPtr GetHwnd() => new WindowInteropHelper(this).Handle;

    public void ApplyCardDimensions(double width, double height)
    {
        CardWidth = width;
        CardHeight = height;
        ScrollMaxHeight = (height + 10) * 3 + 8;
    }

    private readonly ObservableCollection<SwitcherCardVm> _cards = [];
    private int _selectedIndex;
    private System.Windows.Point? _lastMousePos;
    private bool _mouseArmed;

    public event Action<int>? CardClicked;
    public event Action<int>? CardCloseClicked;

    public int CardCount => _cards.Count;
    public SwitcherCardVm? SelectedCard =>
        _selectedIndex >= 0 && _selectedIndex < _cards.Count ? _cards[_selectedIndex] : null;

    public OverlayWindow()
    {
        InitializeComponent();
        CardsItemsControl.ItemsSource = _cards;
    }

    protected override void OnSourceInitialized(EventArgs e)
    {
        base.OnSourceInitialized(e);
        var helper = new WindowInteropHelper(this);
        IntPtr hwnd = helper.Handle;

        // Never steal focus from browser
        int exStyle = Win32Interop.GetWindowLong(hwnd, Win32Interop.GWL_EXSTYLE);
        Win32Interop.SetWindowLong(hwnd, Win32Interop.GWL_EXSTYLE,
            exStyle | Win32Interop.WS_EX_NOACTIVATE | Win32Interop.WS_EX_TOOLWINDOW);

        var source = HwndSource.FromHwnd(hwnd);
        if (source is not null)
        {
            source.AddHook(WndProc);
            if (source.CompositionTarget is not null)
            {
                source.CompositionTarget.BackgroundColor = Colors.Transparent;
            }
        }

        ApplyWindows11Backdrop(hwnd);
    }

    private void ApplyWindows11Backdrop(IntPtr hwnd)
    {
        try
        {
            int dark = 1;
            _ = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_USE_IMMERSIVE_DARK_MODE, ref dark, sizeof(int));

            int round = Win32Interop.DWMWCP_ROUND;
            _ = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_WINDOW_CORNER_PREFERENCE, ref round, sizeof(int));

            var margins = new Win32Interop.MARGINS { Left = -1, Right = -1, Top = -1, Bottom = -1 };
            _ = Win32Interop.DwmExtendFrameIntoClientArea(hwnd, ref margins);

            int backdrop = Win32Interop.DWMSBT_TRANSIENTWINDOW; // True Windows 11 Acrylic
            int hr = Win32Interop.DwmSetWindowAttribute(hwnd, Win32Interop.DWMWA_SYSTEMBACKDROP_TYPE, ref backdrop, sizeof(int));
            if (hr != 0)
            {
                // Graceful fallback for older Windows builds without system backdrop API
                RootBackdropBorder.Background = new SolidColorBrush(System.Windows.Media.Color.FromArgb(242, 32, 32, 32));
            }
        }
        catch
        {
            RootBackdropBorder.Background = new SolidColorBrush(System.Windows.Media.Color.FromArgb(242, 32, 32, 32));
        }
    }

    private static IntPtr WndProc(IntPtr hwnd, int msg, IntPtr wParam, IntPtr lParam, ref bool handled)
    {
        if (msg == Win32Interop.WM_MOUSEACTIVATE)
        {
            handled = true;
            return (IntPtr)Win32Interop.MA_NOACTIVATE;
        }
        return IntPtr.Zero;
    }

    public void LoadTabs(ResolvedBrowserWindow resolved, int maxColumns, int initialIndex)
    {
        _cards.Clear();
        _mouseArmed = false;
        _lastMousePos = null;

        var tabs = resolved.Window.Tabs;
        int cols = Math.Max(1, Math.Min(maxColumns, tabs.Count));
        Columns = cols;

        foreach (var tab in tabs)
        {
            BitmapSource? thumb = null;
            if (resolved.Thumbnails.TryGetValue(tab.Id, out byte[]? thumbBytes))
            {
                thumb = DecodeImage(thumbBytes);
            }

            BitmapSource? fav = null;
            if (!string.IsNullOrEmpty(tab.FaviconKey) && resolved.Favicons.TryGetValue(tab.FaviconKey, out byte[]? favBytes))
            {
                fav = DecodeImage(favBytes);
            }

            _cards.Add(new SwitcherCardVm
            {
                TabId = tab.Id,
                WindowId = resolved.Window.Id,
                Title = string.IsNullOrWhiteSpace(tab.Title) ? "New Tab" : tab.Title,
                Url = tab.Url,
                Domain = string.IsNullOrWhiteSpace(tab.Domain) ? "" : tab.Domain,
                Pinned = tab.Pinned,
                Audible = tab.Audible,
                Thumbnail = thumb,
                Favicon = fav,
                InitialLetter = GetInitial(tab.Domain, tab.Title)
            });
        }

        if (_cards.Count > 0)
        {
            SetSelectedIndex(Math.Clamp(initialIndex, 0, _cards.Count - 1));
        }
    }

    public void LoadSampleTabs(int maxColumns)
    {
        _cards.Clear();
        _mouseArmed = false;
        _lastMousePos = null;

        var samples = new (string title, string domain, string url, bool pinned, bool audible)[]
        {
            ("GitHub — Dashboard", "github.com", "https://github.com", true, false),
            ("Microsoft Edge — TabThumb Switcher", "microsoft.com", "https://microsoft.com", false, false),
            ("YouTube — Lo-fi Coding Radio", "youtube.com", "https://youtube.com", false, true),
            ("Localhost Dev Server", "localhost:3000", "http://localhost:3000", false, false),
            ("Documentation — Reference", "developer.mozilla.org", "https://developer.mozilla.org", false, false),
        };

        Columns = Math.Max(1, Math.Min(maxColumns, samples.Length));
        for (int i = 0; i < samples.Length; i++)
        {
            var s = samples[i];
            _cards.Add(new SwitcherCardVm
            {
                TabId = -(i + 1),
                WindowId = -1,
                Title = s.title,
                Domain = s.domain,
                Url = s.url,
                Pinned = s.pinned,
                Audible = s.audible,
                InitialLetter = GetInitial(s.domain, s.title)
            });
        }
        SetSelectedIndex(1);
    }

    public void ShowCenteredOn(IntPtr targetWindowHwnd)
    {
        UpdateLayout();

        var workArea = Win32Interop.GetMonitorWorkArea(targetWindowHwnd);
        var dpi = VisualTreeHelper.GetDpi(this);
        double scaleX = dpi.DpiScaleX > 0 ? dpi.DpiScaleX : 1.0;
        double scaleY = dpi.DpiScaleY > 0 ? dpi.DpiScaleY : 1.0;

        double monLeft = workArea.Left / scaleX;
        double monTop = workArea.Top / scaleY;
        double monW = workArea.Width / scaleX;
        double monH = workArea.Height / scaleY;

        double winW = ActualWidth > 10 ? ActualWidth : (Columns * (CardWidth + 10) + 24);
        int rows = Math.Min(3, (int)Math.Ceiling(_cards.Count / (double)Math.Max(1, Columns)));
        double winH = ActualHeight > 10 ? ActualHeight : (rows * (CardHeight + 10) + 48);

        Left = Math.Round(monLeft + (monW - winW) / 2.0);
        Top = Math.Round(monTop + (monH - winH) / 2.0);

        if (!IsVisible)
        {
            Show();
        }

        var hwnd = new WindowInteropHelper(this).Handle;
        if (hwnd != IntPtr.Zero)
        {
            Win32Interop.SetWindowPos(hwnd, Win32Interop.HWND_TOPMOST, 0, 0, 0, 0,
                Win32Interop.SWP_NOMOVE | Win32Interop.SWP_NOSIZE | Win32Interop.SWP_NOACTIVATE | Win32Interop.SWP_SHOWWINDOW);
        }

        Dispatcher.BeginInvoke(() =>
        {
            if (!IsVisible) return;
            Left = Math.Round(monLeft + (monW - ActualWidth) / 2.0);
            Top = Math.Round(monTop + (monH - ActualHeight) / 2.0);
            ScrollSelectedIntoView();
        }, System.Windows.Threading.DispatcherPriority.Loaded);
    }

    public void MoveSelection(SwitcherNavCommand cmd)
    {
        if (_cards.Count == 0) return;
        _mouseArmed = false;

        int next = _selectedIndex;
        int cols = Math.Max(1, Columns);

        switch (cmd)
        {
            case SwitcherNavCommand.Next:
            case SwitcherNavCommand.Right:
                next = (_selectedIndex + 1) % _cards.Count;
                break;
            case SwitcherNavCommand.Previous:
            case SwitcherNavCommand.Left:
                next = (_selectedIndex - 1 + _cards.Count) % _cards.Count;
                break;
            case SwitcherNavCommand.Down:
                next = _selectedIndex + cols < _cards.Count ? _selectedIndex + cols : _selectedIndex % cols;
                break;
            case SwitcherNavCommand.Up:
                if (_selectedIndex - cols >= 0)
                {
                    next = _selectedIndex - cols;
                }
                else
                {
                    int col = _selectedIndex % cols;
                    int lastRowStart = ((_cards.Count - 1) / cols) * cols;
                    next = Math.Min(_cards.Count - 1, lastRowStart + col);
                }
                break;
        }

        SetSelectedIndex(next);
    }

    public void RemoveCardByTabId(int tabId)
    {
        int idx = -1;
        for (int i = 0; i < _cards.Count; i++)
        {
            if (_cards[i].TabId == tabId) { idx = i; break; }
        }
        if (idx < 0) return;

        _cards.RemoveAt(idx);
        if (_cards.Count == 0)
        {
            Hide();
            return;
        }

        if (_selectedIndex >= _cards.Count) _selectedIndex = _cards.Count - 1;
        SetSelectedIndex(_selectedIndex);
    }

    private void SetSelectedIndex(int index)
    {
        if (_cards.Count == 0) return;
        index = Math.Clamp(index, 0, _cards.Count - 1);

        for (int i = 0; i < _cards.Count; i++)
        {
            _cards[i].IsSelected = i == index;
        }
        _selectedIndex = index;

        var sel = _cards[index];
        FooterTitle.Text = sel.Title;
        FooterDomain.Text = string.IsNullOrWhiteSpace(sel.Domain) ? "" : $"—  {sel.Domain}";
        ScrollSelectedIntoView();
    }

    private void ScrollSelectedIntoView()
    {
        if (_selectedIndex < 0 || _selectedIndex >= _cards.Count) return;
        if (CardsItemsControl.ItemContainerGenerator.ContainerFromIndex(_selectedIndex) is FrameworkElement fe)
        {
            fe.BringIntoView();
        }
    }

    private void Card_MouseMove(object sender, System.Windows.Input.MouseEventArgs e)
    {
        var pos = e.GetPosition(this);
        if (_lastMousePos is null)
        {
            _lastMousePos = pos;
            return;
        }
        if (!_mouseArmed)
        {
            double dx = pos.X - _lastMousePos.Value.X;
            double dy = pos.Y - _lastMousePos.Value.Y;
            if (dx * dx + dy * dy >= 36)
            {
                _mouseArmed = true;
            }
            else
            {
                return;
            }
        }
        SelectFromSender(sender);
    }

    private void Card_MouseEnter(object sender, System.Windows.Input.MouseEventArgs e)
    {
        if (_mouseArmed)
        {
            SelectFromSender(sender);
        }
    }

    private void SelectFromSender(object sender)
    {
        if (sender is FrameworkElement { DataContext: SwitcherCardVm vm })
        {
            int idx = _cards.IndexOf(vm);
            if (idx >= 0 && idx != _selectedIndex)
            {
                SetSelectedIndex(idx);
            }
        }
    }

    private void Card_MouseLeftButtonDown(object sender, MouseButtonEventArgs e)
    {
        if (sender is FrameworkElement { DataContext: SwitcherCardVm vm })
        {
            int idx = _cards.IndexOf(vm);
            if (idx >= 0)
            {
                SetSelectedIndex(idx);
                CardClicked?.Invoke(idx);
                e.Handled = true;
            }
        }
    }

    private void Card_MouseDown(object sender, MouseButtonEventArgs e)
    {
        if (e.ChangedButton == MouseButton.Middle && sender is FrameworkElement { DataContext: SwitcherCardVm vm })
        {
            CardCloseClicked?.Invoke(vm.TabId);
            e.Handled = true;
        }
    }

    private void CloseCard_Click(object sender, RoutedEventArgs e)
    {
        e.Handled = true;
        if (sender is FrameworkElement { DataContext: SwitcherCardVm vm })
        {
            CardCloseClicked?.Invoke(vm.TabId);
        }
    }

    private static BitmapSource? DecodeImage(byte[] bytes)
    {
        if (bytes is null || bytes.Length == 0) return null;
        try
        {
            using var ms = new MemoryStream(bytes);
            var bmp = new BitmapImage();
            bmp.BeginInit();
            bmp.CacheOption = BitmapCacheOption.OnLoad;
            bmp.StreamSource = ms;
            bmp.EndInit();
            bmp.Freeze();
            return bmp;
        }
        catch
        {
            return null;
        }
    }

    private static string GetInitial(string domain, string title)
    {
        string s = !string.IsNullOrWhiteSpace(domain) ? domain : title;
        if (s.StartsWith("www.", StringComparison.OrdinalIgnoreCase)) s = s[4..];
        foreach (char c in s)
        {
            if (char.IsLetterOrDigit(c)) return char.ToUpperInvariant(c).ToString();
        }
        return "T";
    }
}
