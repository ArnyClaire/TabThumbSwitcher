using System.Reflection;
using System.Windows;
using System.Windows.Interop;
using System.Windows.Threading;
using TabThumbSwitcher.Models;
using TabThumbSwitcher.Services;
using WinForms = System.Windows.Forms;
using Drawing = System.Drawing;

namespace TabThumbSwitcher;

public partial class App : System.Windows.Application
{
    private const string MutexName = @"Local\TabThumbSwitcher_MV3_SingleInstance";
    private const string ShowEventName = @"Local\TabThumbSwitcher_ShowSettingsEvent";

    private Mutex? _singleInstanceMutex;
    private bool _ownsMutex;
    private EventWaitHandle? _showSettingsEvent;
    private CancellationTokenSource? _signalCts;

    private AppSettings _settings = new();
    private BrowserHubServer? _hub;
    private KeyboardHookService? _hook;
    private OutsideClickHookService? _outsideClickHook;
    private OverlayWindow? _overlay;
    private MainWindow? _mainWindow;

    private WinForms.NotifyIcon? _trayIcon;
    private WinForms.ToolStripMenuItem? _statusMenuItem;
    private WinForms.ToolStripMenuItem? _enabledMenuItem;
    private WinForms.ToolStripMenuItem? _autoStartMenuItem;

    // Active Ctrl+Tab (or Preview) session state
    private volatile bool _sessionActive;
    private bool _overlayShown;
    private bool _previewMode;
    private ResolvedBrowserWindow? _activeSessionTarget;
    private IntPtr _sessionHwnd = IntPtr.Zero;
    private DispatcherTimer? _showDelayTimer;
    private DispatcherTimer? _ctrlWatchdogTimer;
    private bool _isExiting;

    protected override void OnStartup(StartupEventArgs e)
    {
        base.OnStartup(e);

        _singleInstanceMutex = new Mutex(true, MutexName, out bool createdNew);
        _ownsMutex = createdNew;
        if (!createdNew)
        {
            // Signal already-running instance to pop open its Settings window (unless --minimized)
            bool silent = e.Args.Any(a => a.Equals("--minimized", StringComparison.OrdinalIgnoreCase));
            if (!silent)
            {
                try
                {
                    using var ev = EventWaitHandle.OpenExisting(ShowEventName);
                    ev.Set();
                }
                catch { }
            }
            Shutdown();
            return;
        }

        StartShowSignalListener();

        _settings = AppSettings.Load();

        _hub = new BrowserHubServer();
        _hub.ClientsChanged += () => Dispatcher.BeginInvoke(UpdateAllStatus);
        _hub.ThumbnailUpdated += (_, _, _) => Dispatcher.BeginInvoke(UpdateAllStatus);
        _hub.Start();

        _overlay = new OverlayWindow();
        ApplyOverlayAppearance();
        _overlay.CardClicked += _ =>
        {
            if (_previewMode) CancelSession();
            else ConfirmSession();
        };
        _overlay.CardCloseClicked += tabId =>
        {
            if (_previewMode) _overlay.RemoveCardByTabId(tabId);
            else CloseTabFromSession(tabId);
        };

        _outsideClickHook = new OutsideClickHookService();
        _outsideClickHook.OutsideClicked += () => Dispatcher.BeginInvoke(CancelSession);

        _showDelayTimer = new DispatcherTimer();
        _showDelayTimer.Tick += (_, _) =>
        {
            _showDelayTimer.Stop();
            if (_sessionActive && !_overlayShown)
            {
                ShowOverlayNow();
            }
        };

        _ctrlWatchdogTimer = new DispatcherTimer { Interval = TimeSpan.FromMilliseconds(90) };
        _ctrlWatchdogTimer.Tick += (_, _) =>
        {
            if (!_sessionActive)
            {
                _ctrlWatchdogTimer.Stop();
                return;
            }
            if (_previewMode) return;

            if (_sessionHwnd != IntPtr.Zero && Win32Interop.GetForegroundWindow() != _sessionHwnd)
            {
                CancelSession();
                return;
            }
            if (!Win32Interop.IsKeyDown(Win32Interop.VK_CONTROL))
            {
                ConfirmSession();
            }
        };

        _hook = new KeyboardHookService
        {
            IsEnabled = _settings.Enabled,
            IsSessionActive = () => _sessionActive,
            CanInterceptForeground = CanInterceptWindow
        };
        _hook.SessionTriggered += (hwnd, reverse) =>
        {
            _sessionActive = true;
            _previewMode = false;
            _sessionHwnd = hwnd;
            Dispatcher.BeginInvoke(() => StartSession(hwnd, reverse));
        };
        _hook.NavigationReceived += cmd => Dispatcher.BeginInvoke(() => HandleNavigation(cmd));
        _hook.CtrlReleased += () =>
        {
            if (!_previewMode) Dispatcher.BeginInvoke(ConfirmSession);
        };
        _hook.Start();

        SetupMainWindow();
        SetupTrayIcon();
        UpdateAllStatus();

        bool startMinimized = e.Args.Any(a => a.Equals("--minimized", StringComparison.OrdinalIgnoreCase));
        if (!startMinimized)
        {
            ShowSettingsWindow();
        }
    }

    private void StartShowSignalListener()
    {
        try
        {
            _showSettingsEvent = new EventWaitHandle(false, EventResetMode.AutoReset, ShowEventName);
            _signalCts = new CancellationTokenSource();
            var ct = _signalCts.Token;
            var handles = new WaitHandle[] { _showSettingsEvent, ct.WaitHandle };

            var thread = new Thread(() =>
            {
                while (!ct.IsCancellationRequested)
                {
                    int idx = WaitHandle.WaitAny(handles);
                    if (idx == 0)
                    {
                        Dispatcher.BeginInvoke(ShowSettingsWindow);
                    }
                    else
                    {
                        break;
                    }
                }
            })
            { IsBackground = true, Name = "ShowSettingsListener" };
            thread.Start();
        }
        catch { }
    }

    private void SetupMainWindow()
    {
        _mainWindow = new MainWindow(_settings);
        _mainWindow.SettingsChanged += () =>
        {
            if (_hook is not null) _hook.IsEnabled = _settings.Enabled;
            ApplyOverlayAppearance();
            SyncTrayMenuChecks();
        };
        _mainWindow.PreviewRequested += ShowPreviewOverlay;
        _mainWindow.SyncRequested += () => _ = _hub?.RequestSyncAllAsync();
        _mainWindow.ExitRequested += ExitApplication;
    }

    private void ApplyOverlayAppearance()
    {
        if (_overlay is null) return;
        var (w, h) = _settings.GetCardDimensions();
        _overlay.ApplyCardDimensions(w, h);
    }

    private void ShowSettingsWindow()
    {
        if (_mainWindow is null || _isExiting) return;
        _mainWindow.SyncControlsFromSettings();
        UpdateAllStatus();

        if (!_mainWindow.IsVisible)
        {
            _mainWindow.Show();
        }
        if (_mainWindow.WindowState == WindowState.Minimized)
        {
            _mainWindow.WindowState = WindowState.Normal;
        }
        _mainWindow.Activate();
        _mainWindow.Topmost = true;
        _mainWindow.Topmost = false;
        _mainWindow.Focus();
    }

    private void ShowPreviewOverlay()
    {
        if (_overlay is null || _hub is null) return;
        CancelSession();

        ApplyOverlayAppearance();
        var live = _hub.GetBestWindowForPreview();
        if (live is not null)
        {
            int initIdx = live.Window.Tabs.Count > 1 ? 1 : 0;
            _overlay.LoadTabs(live, _settings.MaxColumns, initIdx);
        }
        else
        {
            _overlay.LoadSampleTabs(_settings.MaxColumns);
        }

        _previewMode = true;
        _sessionActive = true;
        _overlayShown = false;
        _sessionHwnd = _mainWindow is not null ? new WindowInteropHelper(_mainWindow).Handle : Win32Interop.GetForegroundWindow();

        ShowOverlayNow();
    }

    private bool CanInterceptWindow(IntPtr hwnd)
    {
        if (_hub is null || hwnd == IntPtr.Zero) return false;
        string proc = Win32Interop.GetForegroundProcessName(hwnd);
        if (proc != "msedge" && proc != "chrome") return false;

        string title = Win32Interop.GetWindowTitle(hwnd);
        Win32Interop.GetWindowRect(hwnd, out var rect);
        var resolved = _hub.ResolveActiveWindow(proc, title, rect);
        return resolved is not null && resolved.Window.Tabs.Count >= 2;
    }

    private void StartSession(IntPtr hwnd, bool reverse)
    {
        if (!_sessionActive || _hub is null || _overlay is null) return;

        string proc = Win32Interop.GetForegroundProcessName(hwnd);
        string title = Win32Interop.GetWindowTitle(hwnd);
        Win32Interop.GetWindowRect(hwnd, out var rect);

        var resolved = _hub.ResolveActiveWindow(proc, title, rect);
        if (resolved is null || resolved.Window.Tabs.Count < 2)
        {
            EndSessionCleanup();
            return;
        }

        _activeSessionTarget = resolved;
        _sessionHwnd = hwnd;
        _overlayShown = false;
        ApplyOverlayAppearance();

        int initialIdx = reverse ? resolved.Window.Tabs.Count - 1 : 1;
        _overlay.LoadTabs(resolved, _settings.MaxColumns, initialIdx);

        _ctrlWatchdogTimer?.Start();

        if (_settings.QuickTapDelayMs <= 0)
        {
            ShowOverlayNow();
        }
        else
        {
            _showDelayTimer!.Interval = TimeSpan.FromMilliseconds(_settings.QuickTapDelayMs);
            _showDelayTimer.Start();
        }
    }

    private void ShowOverlayNow()
    {
        if (!_sessionActive || _overlay is null || _overlayShown) return;
        _overlayShown = true;
        _overlay.ShowCenteredOn(_sessionHwnd);

        if (_settings.ClickOutsideToCancel || _previewMode)
        {
            _outsideClickHook?.Start(() => _overlay.GetHwnd());
        }
    }

    private void HandleNavigation(SwitcherNavCommand cmd)
    {
        if (!_sessionActive || _overlay is null) return;

        switch (cmd)
        {
            case SwitcherNavCommand.Cancel:
                CancelSession();
                return;

            case SwitcherNavCommand.Confirm:
                if (_previewMode) CancelSession();
                else ConfirmSession();
                return;

            case SwitcherNavCommand.CloseSelected:
                if (_overlay.SelectedCard is { } card)
                {
                    if (_previewMode) _overlay.RemoveCardByTabId(card.TabId);
                    else CloseTabFromSession(card.TabId);
                }
                return;

            default:
                if (!_overlayShown)
                {
                    _showDelayTimer?.Stop();
                    ShowOverlayNow();
                }
                _overlay.MoveSelection(cmd);
                break;
        }
    }

    private void CloseTabFromSession(int tabId)
    {
        if (_hub is null || _overlay is null || _activeSessionTarget is null) return;
        _ = _hub.SendCloseTabAsync(_activeSessionTarget.ClientId, tabId);
        _overlay.RemoveCardByTabId(tabId);
        if (_overlay.CardCount == 0)
        {
            CancelSession();
        }
    }

    private void ConfirmSession()
    {
        if (!_sessionActive) return;

        var target = _activeSessionTarget;
        var selected = _overlay?.SelectedCard;
        bool wasPreview = _previewMode;

        EndSessionCleanup();

        if (!wasPreview && _hub is not null && target is not null && selected is not null)
        {
            _ = _hub.SendActivateTabAsync(target.ClientId, selected.WindowId, selected.TabId);
        }
    }

    private void CancelSession()
    {
        if (!_sessionActive) return;
        EndSessionCleanup();
    }

    private void EndSessionCleanup()
    {
        _sessionActive = false;
        _overlayShown = false;
        _previewMode = false;
        _activeSessionTarget = null;
        _showDelayTimer?.Stop();
        _ctrlWatchdogTimer?.Stop();
        _outsideClickHook?.Stop();
        if (_overlay is not null && _overlay.IsVisible)
        {
            _overlay.Hide();
        }
    }

    private void SetupTrayIcon()
    {
        Drawing.Icon? icon = null;
        try
        {
            var asm = Assembly.GetExecutingAssembly();
            string? resName = asm.GetManifestResourceNames().FirstOrDefault(n => n.EndsWith("app.ico", StringComparison.OrdinalIgnoreCase));
            if (resName is not null)
            {
                using var stream = asm.GetManifestResourceStream(resName);
                if (stream is not null) icon = new Drawing.Icon(stream);
            }
        }
        catch { }

        var menu = new WinForms.ContextMenuStrip();

        var openItem = new WinForms.ToolStripMenuItem("Mở cài đặt...")
        {
            Font = new Drawing.Font("Segoe UI", 9f, Drawing.FontStyle.Bold)
        };
        openItem.Click += (_, _) => ShowSettingsWindow();
        menu.Items.Add(openItem);

        _statusMenuItem = new WinForms.ToolStripMenuItem("Đang chờ kết nối trình duyệt...") { Enabled = false };
        menu.Items.Add(_statusMenuItem);
        menu.Items.Add(new WinForms.ToolStripSeparator());

        _enabledMenuItem = new WinForms.ToolStripMenuItem("Bật bắt phím Ctrl + Tab")
        {
            Checked = _settings.Enabled,
            CheckOnClick = true
        };
        _enabledMenuItem.CheckedChanged += (_, _) =>
        {
            _settings.Enabled = _enabledMenuItem.Checked;
            if (_hook is not null) _hook.IsEnabled = _settings.Enabled;
            _settings.Save();
            _mainWindow?.SyncControlsFromSettings();
        };
        menu.Items.Add(_enabledMenuItem);

        _autoStartMenuItem = new WinForms.ToolStripMenuItem("Khởi động cùng Windows")
        {
            Checked = AppSettings.IsAutoStartEnabled(),
            CheckOnClick = true
        };
        _autoStartMenuItem.CheckedChanged += (_, _) =>
        {
            AppSettings.SetAutoStart(_autoStartMenuItem.Checked);
            _mainWindow?.SyncControlsFromSettings();
        };
        menu.Items.Add(_autoStartMenuItem);

        menu.Items.Add(new WinForms.ToolStripSeparator());

        var syncItem = new WinForms.ToolStripMenuItem("Đồng bộ lại danh sách tab");
        syncItem.Click += (_, _) => _ = _hub?.RequestSyncAllAsync();
        menu.Items.Add(syncItem);

        var exitItem = new WinForms.ToolStripMenuItem("Thoát");
        exitItem.Click += (_, _) => ExitApplication();
        menu.Items.Add(exitItem);

        _trayIcon = new WinForms.NotifyIcon
        {
            Icon = icon ?? Drawing.SystemIcons.Application,
            Text = "TabThumb Switcher",
            ContextMenuStrip = menu,
            Visible = true
        };
        _trayIcon.MouseClick += (_, args) =>
        {
            if (args.Button == WinForms.MouseButtons.Left)
            {
                ShowSettingsWindow();
            }
        };
    }

    private void SyncTrayMenuChecks()
    {
        if (_enabledMenuItem is not null && _enabledMenuItem.Checked != _settings.Enabled)
            _enabledMenuItem.Checked = _settings.Enabled;
        bool auto = AppSettings.IsAutoStartEnabled();
        if (_autoStartMenuItem is not null && _autoStartMenuItem.Checked != auto)
            _autoStartMenuItem.Checked = auto;
    }

    private void UpdateAllStatus()
    {
        if (_hub is null) return;
        var (edge, chrome, tabs, thumbs) = _hub.GetDetailedStats();

        _mainWindow?.UpdateConnectionStats(edge, chrome, tabs, thumbs);

        if (_statusMenuItem is not null && _trayIcon is not null)
        {
            string text;
            if (edge == 0 && chrome == 0)
            {
                text = "Chưa kết nối trình duyệt nào";
            }
            else
            {
                var parts = new List<string>();
                if (edge > 0) parts.Add($"{edge} Edge");
                if (chrome > 0) parts.Add($"{chrome} Chrome");
                text = "Đã kết nối: " + string.Join(", ", parts);
            }
            _statusMenuItem.Text = text;
            _trayIcon.Text = text.Length > 63 ? text[..63] : text;
        }
    }

    private void ExitApplication()
    {
        _isExiting = true;
        Shutdown();
    }

    protected override void OnExit(ExitEventArgs e)
    {
        EndSessionCleanup();
        _signalCts?.Cancel();
        _showSettingsEvent?.Dispose();
        _signalCts?.Dispose();
        _outsideClickHook?.Dispose();
        _hook?.Dispose();
        _hub?.Dispose();
        if (_trayIcon is not null)
        {
            _trayIcon.Visible = false;
            _trayIcon.Dispose();
        }
        if (_ownsMutex)
        {
            try { _singleInstanceMutex?.ReleaseMutex(); } catch { }
        }
        _singleInstanceMutex?.Dispose();
        base.OnExit(e);
    }
}
