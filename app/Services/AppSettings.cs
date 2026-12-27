using System.IO;
using System.Text.Json;
using Microsoft.Win32;

namespace TabThumbSwitcher.Services;

public sealed class AppSettings
{
    private const string RunRegistryPath = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string RunValueName = "TabThumbSwitcher";
    public const string MsixStartupTaskId = "TabThumbSwitcherStartup";

    private static readonly string SettingsDir = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData),
        "TabThumbSwitcher");

    private static readonly string SettingsPath = Path.Combine(SettingsDir, "settings.json");

    public bool Enabled { get; set; } = true;
    public int QuickTapDelayMs { get; set; } = 120; // 0 = show immediately, 120 = flicker-free quick A<->B tap
    public int MaxColumns { get; set; } = 5;
    public string CardSize { get; set; } = "medium"; // small | medium | large
    public bool ClickOutsideToCancel { get; set; } = true;
    public string Language { get; set; } = "auto"; // auto | en | vi

    public (double width, double height) GetCardDimensions() => CardSize switch
    {
        "small" => (196, 140),
        "large" => (264, 186),
        _ => (228, 162)
    };

    public static AppSettings Load()
    {
        try
        {
            if (File.Exists(SettingsPath))
            {
                string json = File.ReadAllText(SettingsPath);
                return JsonSerializer.Deserialize<AppSettings>(json) ?? new AppSettings();
            }
        }
        catch { }
        return new AppSettings();
    }

    public void Save()
    {
        try
        {
            Directory.CreateDirectory(SettingsDir);
            string json = JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true });
            File.WriteAllText(SettingsPath, json);
        }
        catch { }
    }

    public static bool IsAutoStartEnabled()
    {
        if (Win32Interop.IsRunningAsMsix())
        {
            try
            {
                var task = Windows.ApplicationModel.StartupTask.GetAsync(MsixStartupTaskId).AsTask().GetAwaiter().GetResult();
                return task.State is Windows.ApplicationModel.StartupTaskState.Enabled
                    or Windows.ApplicationModel.StartupTaskState.EnabledByPolicy;
            }
            catch
            {
                return false;
            }
        }

        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunRegistryPath, writable: false);
            return key?.GetValue(RunValueName) is string val && !string.IsNullOrWhiteSpace(val);
        }
        catch
        {
            return false;
        }
    }

    public static void SetAutoStart(bool enabled)
    {
        if (Win32Interop.IsRunningAsMsix())
        {
            try
            {
                var task = Windows.ApplicationModel.StartupTask.GetAsync(MsixStartupTaskId).AsTask().GetAwaiter().GetResult();
                if (enabled)
                {
                    if (task.State == Windows.ApplicationModel.StartupTaskState.DisabledByUser)
                    {
                        // User explicitly disabled it in Windows Task Manager / Startup Apps -> open Settings directly
                        System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo("ms-settings:startupapps") { UseShellExecute = true });
                    }
                    else
                    {
                        _ = task.RequestEnableAsync().AsTask().GetAwaiter().GetResult();
                    }
                }
                else
                {
                    task.Disable();
                }
            }
            catch { }
            return;
        }

        try
        {
            using var key = Registry.CurrentUser.OpenSubKey(RunRegistryPath, writable: true)
                            ?? Registry.CurrentUser.CreateSubKey(RunRegistryPath);
            if (enabled)
            {
                string exePath = Environment.ProcessPath ?? string.Empty;
                if (!string.IsNullOrWhiteSpace(exePath))
                {
                    key.SetValue(RunValueName, $"\"{exePath}\" --minimized");
                }
            }
            else
            {
                key.DeleteValue(RunValueName, throwOnMissingValue: false);
            }
        }
        catch { }
    }
}
