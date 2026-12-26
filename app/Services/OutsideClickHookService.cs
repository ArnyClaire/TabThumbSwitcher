using System.Diagnostics;
using System.Runtime.InteropServices;

namespace TabThumbSwitcher.Services;

/// <summary>
/// Lightweight low-level mouse hook that is ONLY installed while the switcher overlay is visible,
/// detecting clicks outside the overlay bounds to cancel cleanly without leaking Ctrl+Click to the browser.
/// </summary>
public sealed class OutsideClickHookService : IDisposable
{
    private readonly Win32Interop.LowLevelMouseProc _mouseProc;
    private IntPtr _hookHandle = IntPtr.Zero;
    private Func<IntPtr>? _getOverlayHwnd;
    private int _swallowUpMessage;

    public event Action? OutsideClicked;

    public OutsideClickHookService()
    {
        _mouseProc = MouseHookCallback;
    }

    public void Start(Func<IntPtr> getOverlayHwnd)
    {
        _getOverlayHwnd = getOverlayHwnd;
        _swallowUpMessage = 0;
        if (_hookHandle != IntPtr.Zero) return;

        using var curProcess = Process.GetCurrentProcess();
        using var curModule = curProcess.MainModule;
        IntPtr hMod = Win32Interop.GetModuleHandle(curModule?.ModuleName);
        _hookHandle = Win32Interop.SetWindowsHookEx(Win32Interop.WH_MOUSE_LL, _mouseProc, hMod, 0);
    }

    public void Stop()
    {
        _swallowUpMessage = 0;
        if (_hookHandle != IntPtr.Zero)
        {
            Win32Interop.UnhookWindowsHookEx(_hookHandle);
            _hookHandle = IntPtr.Zero;
        }
    }

    private IntPtr MouseHookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode >= 0)
        {
            int msg = wParam.ToInt32();

            // Swallow matching button-up for a swallowed outside click so web pages don't receive stray events
            if (_swallowUpMessage != 0 && msg == _swallowUpMessage)
            {
                _swallowUpMessage = 0;
                return (IntPtr)1;
            }

            if (msg == Win32Interop.WM_LBUTTONDOWN ||
                msg == Win32Interop.WM_RBUTTONDOWN ||
                msg == Win32Interop.WM_MBUTTONDOWN)
            {
                IntPtr hwnd = _getOverlayHwnd?.Invoke() ?? IntPtr.Zero;
                if (hwnd != IntPtr.Zero && Win32Interop.GetWindowRect(hwnd, out var rect))
                {
                    var info = Marshal.PtrToStructure<Win32Interop.MSLLHOOKSTRUCT>(lParam);
                    bool inside = info.pt.X >= rect.Left && info.pt.X <= rect.Right &&
                                  info.pt.Y >= rect.Top && info.pt.Y <= rect.Bottom;
                    if (!inside)
                    {
                        _swallowUpMessage = msg switch
                        {
                            Win32Interop.WM_LBUTTONDOWN => Win32Interop.WM_LBUTTONUP,
                            Win32Interop.WM_RBUTTONDOWN => Win32Interop.WM_RBUTTONUP,
                            Win32Interop.WM_MBUTTONDOWN => Win32Interop.WM_MBUTTONUP,
                            _ => 0
                        };
                        OutsideClicked?.Invoke();
                        return (IntPtr)1;
                    }
                }
            }
        }

        return Win32Interop.CallNextHookEx(_hookHandle, nCode, wParam, lParam);
    }

    public void Dispose() => Stop();
}
