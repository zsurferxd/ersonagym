using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace CostaGym.ScannerTray;

public sealed class AppConfig
{
    public string SupabaseUrl { get; set; } = "https://qpvfgseqxhvkeqkdtmxv.supabase.co";
    public string SupabaseAnonKey { get; set; } = "sb_publishable_ila-pvrqtm8Y9-rJC7xQ7g_MYyyKFJG";
    public string Username { get; set; } = "";
    public string PasswordProtected { get; set; } = "";
    public string ScannerVid { get; set; } = "";
    public string ScannerPid { get; set; } = "";
    public string ScannerDevice { get; set; } = "";
    public bool SuppressScannerKeys { get; set; } = true;

    [JsonIgnore]
    public string Password
    {
        get => Unprotect(PasswordProtected);
        set => PasswordProtected = Protect(value);
    }

    public static string Dir { get; } = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.ApplicationData), "CostaGymScanner");

    public static string ConfigPath { get; } = Path.Combine(Dir, "config.json");
    public static string LogPath { get; } = Path.Combine(Dir, "scanner.log");

    public static AppConfig Load()
    {
        try
        {
            if (File.Exists(ConfigPath))
                return JsonSerializer.Deserialize<AppConfig>(File.ReadAllText(ConfigPath)) ?? new AppConfig();
        }
        catch (Exception ex)
        {
            Log.Write("config load gagal: " + ex.Message);
        }
        return new AppConfig();
    }

    public void Save()
    {
        Directory.CreateDirectory(Dir);
        var tmp = ConfigPath + ".tmp";
        File.WriteAllText(tmp, JsonSerializer.Serialize(this, new JsonSerializerOptions { WriteIndented = true }));
        File.Move(tmp, ConfigPath, overwrite: true);
    }

    private static string Protect(string value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        var bytes = ProtectedData.Protect(Encoding.UTF8.GetBytes(value), null, DataProtectionScope.CurrentUser);
        return Convert.ToBase64String(bytes);
    }

    private static string Unprotect(string value)
    {
        if (string.IsNullOrEmpty(value)) return "";
        try
        {
            return Encoding.UTF8.GetString(
                ProtectedData.Unprotect(Convert.FromBase64String(value), null, DataProtectionScope.CurrentUser));
        }
        catch
        {
            return "";
        }
    }
}

internal static class Log
{
    private static readonly object Gate = new();

    public static void Write(string message)
    {
        try
        {
            lock (Gate)
            {
                Directory.CreateDirectory(AppConfig.Dir);
                File.AppendAllText(AppConfig.LogPath, $"{DateTime.Now:yyyy-MM-dd HH:mm:ss} {message}{Environment.NewLine}");
            }
        }
        catch
        {
            // Logging must never crash the tray app.
        }
    }
}
