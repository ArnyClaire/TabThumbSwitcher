using System.Diagnostics;
using System.Runtime.InteropServices;

namespace TabThumbSwitcher.Services;

public enum SwitcherNavCommand
{
    Next,
    Previous,
    Left,
    Right,
    Up,
    Down,
    CloseSelected,
    Confirm,
    Cancel
}

public sealed class KeyboardHookService : IDisposable
{
    private readonly Win32Interop.LowLevelKeyboardProc _hookProc;
    private IntPtr _hookHandle = IntPtr.Zero;

    private bool _tabHeld;
    private long _lastTabAdvanceTick;
    private const long TabRepeatThrottleMs = 105;

    public bool IsEnabled { get; set; } = true;
    public Func<bool> IsSessionActive { get; set; } = () => false;
    public Func<IntPtr, bool> CanInterceptForeground { get; set; } = _ => false;

    public event Action<IntPtr, bool>? SessionTriggered; // (foregroundHwnd, reverse)
    public event Action<SwitcherNavCommand>? NavigationReceived;
    public event Action? CtrlReleased;

    public KeyboardHookService()
    {
        _hookProc = HookCallback;
    }

    public void Start()
    {
        if (_hookHandle != IntPtr.Zero) return;
        using var curProcess = Process.GetCurrentProcess();
        using var curModule = curProcess.MainModule;
        IntPtr hMod = Win32Interop.GetModuleHandle(curModule?.ModuleName);
        _hookHandle = Win32Interop.SetWindowsHookEx(Win32Interop.WH_KEYBOARD_LL, _hookProc, hMod, 0);
    }

    private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0 && IsEnabled)
        {
            int msg = wParam.ToInt32();
            var info = Marshal.PtrToStructure<Win32Interop.KBDLLHOOKSTRUCT>(lParam);
            int vk = (int)info.vkCode;
            bool isKeyDown = msg == Win32Interop.WM_KEYDOWN || msg == Win32Interop.WM_SYSKEYDOWN;
            bool isKeyUp = msg == Win32Interop.WM_KEYUP || msg == Win32Interop.WM_SYSKEYUP;

            // Track Tab key up for clean auto-repeat throttling
            if (vk == Win32Interop.VK_TAB && isKeyUp)
            {
                _tabHeld = false;
            }

            // Detect Ctrl release when a session is active
            if (isKeyUp && (vk == Win32Interop.VK_LCONTROL || vk == Win32Interop.VK_RCONTROL || vk == Win32Interop.VK_CONTROL))
            {
                if (IsSessionActive())
                {
                    _tabHeld = false;
                    CtrlReleased?.Invoke();
                }
                return Win32Interop.CallNextHookEx(_hookHandle, nCode, wParam, lParam);
            }

            // While session is active, intercept navigation/cancel/close keys
            if (IsSessionActive() && isKeyDown)
            {
                if (vk == Win32Interop.VK_TAB)
                {
                    long now = Environment.TickCount64;
                    if (_tabHeld && now - _lastTabAdvanceTick < TabRepeatThrottleMs)
                    {
                        return (IntPtr)1;
                    }
                    _tabHeld = true;
                    _lastTabAdvanceTick = now;
                    bool shift = Win32Interop.IsKeyDown(Win32Interop.VK_SHIFT);
                    NavigationReceived?.Invoke(shift ? SwitcherNavCommand.Previous : SwitcherNavCommand.Next);
                    return (IntPtr)1;
                }

                switch (vk)
                {
                    case Win32Interop.VK_ESCAPE:
                        NavigationReceived?.Invoke(SwitcherNavCommand.Cancel);
                        return (IntPtr)1;
                    case Win32Interop.VK_LEFT:
                        NavigationReceived?.Invoke(SwitcherNavCommand.Left);
                        return (IntPtr)1;
                    case Win32Interop.VK_RIGHT:
                        NavigationReceived?.Invoke(SwitcherNavCommand.Right);
                        return (IntPtr)1;
                    case Win32Interop.VK_UP:
                        NavigationReceived?.Invoke(SwitcherNavCommand.Up);
                        return (IntPtr)1;
                    case Win32Interop.VK_DOWN:
                        NavigationReceived?.Invoke(SwitcherNavCommand.Down);
                        return (IntPtr)1;
                    case Win32Interop.VK_DELETE:
                    case Win32Interop.VK_W:
                        NavigationReceived?.Invoke(SwitcherNavCommand.CloseSelected);
                        return (IntPtr)1;
                    case Win32Interop.VK_RETURN:
                        NavigationReceived?.Invoke(SwitcherNavCommand.Confirm);
                        return (IntPtr)1;
                }
            }

            // Trigger new session on Ctrl+Tab or Ctrl+Shift+Tab inside matched browser
            if (isKeyDown && vk == Win32Interop.VK_TAB && !IsSessionActive())
            {
                bool ctrl = Win32Interop.IsKeyDown(Win32Interop.VK_CONTROL);
                bool alt = Win32Interop.IsKeyDown(Win32Interop.VK_MENU);
                bool win = Win32Interop.IsKeyDown(Win32Interop.VK_LWIN) || Win32Interop.IsKeyDown(Win32Interop.VK_RWIN);

                if (ctrl && !alt && !win)
                {
                    IntPtr fg = Win32Interop.GetForegroundWindow();
                    if (CanInterceptForeground(fg))
                    {
                        _tabHeld = true;
                        _lastTabAdvanceTick = Environment.TickCount64;
                        bool shift = Win32Interop.IsKeyDown(Win32Interop.VK_SHIFT);
                        SessionTriggered?.Invoke(fg, shift);
                        return (IntPtr)1;
                    }
                }
            }
        }

        return Win32Interop.CallNextHookEx(_hookHandle, nCode, wParam, lParam);
    }

    public void Dispose()
    {
        if (_hookHandle != IntPtr.Zero)
        {
            Win32Interop.UnhookWindowsHookEx(_hookHandle);
            _hookHandle = IntPtr.Zero;
        }
    }
}
