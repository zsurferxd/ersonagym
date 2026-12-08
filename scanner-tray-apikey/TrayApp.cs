using System.Diagnostics;
using System.Globalization;
using System.IO;
using Microsoft.Win32;

namespace CostaGym.ScannerTray;

internal sealed class TrayApp : ApplicationContext
{
    private readonly AppConfig _config;
    private readonly NotifyIcon _notify;
    private readonly ContextMenuStrip _menu;
    private readonly ToolStripMenuItem _statusItem;
    private readonly ToolStripMenuItem _suppressItem;
    private readonly ToolStripMenuItem _autoStartItem;
    private readonly Control _ui = new();
    private readonly SemaphoreSlim _scanLock = new(1, 1);
    private ScannerInput? _input;
    private SupabaseApi _api;
    private StatusPopup? _popup;
    private string _lastToken = "";
    private DateTime _lastTokenAt = DateTime.MinValue;
    private bool _exiting;

    public TrayApp()
    {
        _config = AppConfig.Load();
        _api = new SupabaseApi(_config);
        _ = _ui.Handle; // marshal helper must have a handle before any background call

        _statusItem = new ToolStripMenuItem("Status: belum login") { Enabled = false };

        _suppressItem = new ToolStripMenuItem("Tahan ketikan scanner (suppress)")
        {
            CheckOnClick = true,
            Checked = _config.SuppressScannerKeys,
        };
        _suppressItem.CheckedChanged += (_, _) =>
        {
            _config.SuppressScannerKeys = _suppressItem.Checked;
            _config.Save();
        };

        _autoStartItem = new ToolStripMenuItem("Jalankan saat Windows menyala")
        {
            CheckOnClick = true,
            Checked = AutoStart.IsEnabled(),
        };
        _autoStartItem.CheckedChanged += (_, _) =>
        {
            try
            {
                AutoStart.Set(_autoStartItem.Checked);
            }
            catch (Exception ex)
            {
                Log.Write("autostart gagal: " + ex.Message);
                ShowNotice("Auto-start Gagal", ex.Message, true);
            }
        };

        _menu = new ContextMenuStrip();
        _menu.Items.Add(_statusItem);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(new ToolStripMenuItem("Kenali scanner (scan 1 kartu)", null, (_, _) => LearnScanner()));
        _menu.Items.Add(new ToolStripMenuItem("Tes login / koneksi", null, async (_, _) => await TestConnectionAsync()));
        _menu.Items.Add(new ToolStripMenuItem("Pengaturan...", null, (_, _) => OpenSettings()));
        _menu.Items.Add(_suppressItem);
        _menu.Items.Add(_autoStartItem);
        _menu.Items.Add(new ToolStripSeparator());
        _menu.Items.Add(new ToolStripMenuItem("Buka file log", null, (_, _) => OpenLog()));
        _menu.Items.Add(new ToolStripMenuItem("Keluar", null, (_, _) => ExitApp()));

        _notify = new NotifyIcon
        {
            Icon = TrayIcon.Create(),
            Text = "Costa Gym Scanner (API Key Test)",
            Visible = true,
            ContextMenuStrip = _menu,
        };
        _notify.DoubleClick += (_, _) => OpenSettings();

        try
        {
            _input = new ScannerInput(_config, payload => _ = HandleScanAsync(payload), OnScannerDetected);
        }
        catch (Exception ex)
        {
            Log.Write("scanner input gagal: " + ex.Message);
            ShowNotice("Costa Gym Scanner", "Gagal mengaktifkan scanner listener: " + ex.Message, true);
        }

        if (_input is { ScannerConfigured: true })
            ShowNotice("Costa Gym Scanner", "Siap. Scan kartu member untuk check-in.", false);
        else if (_input != null)
            ShowNotice("Scanner Belum Dikenali",
                "Klik kanan ikon CG > Kenali scanner, lalu scan 1 kartu member.", true);

        _ = WarmUpAsync();
    }

    private async Task WarmUpAsync()
    {
        try
        {
            var status = await _api.TestAsync();
            Ui(() => _statusItem.Text = status);
        }
        catch (Exception ex)
        {
            Ui(() => _statusItem.Text = "Koneksi gagal: " + ex.Message);
        }
    }

    private void LearnScanner()
    {
        if (_input == null)
        {
            ShowNotice("Kenali Scanner", "Scanner listener tidak aktif. Buka log untuk detail.", true);
            return;
        }

        _input.BeginLearn();
        ShowNotice("Kenali Scanner",
            "Scan 1 kartu member sekarang. Aplikasi akan mengingat perangkat ini (8 detik).", false);
    }

    private void OnScannerDetected(string device, string vid, string pid)
    {
        if (device.Length == 0 && (vid.Length == 0 || pid.Length == 0))
        {
            Log.Write("scanner learn gagal: identitas perangkat tidak terbaca");
            ShowNotice("Scanner Tidak Dikenali",
                "Perangkat tidak bisa dibaca. Coba lagi dari menu Kenali scanner.", true);
            return;
        }

        _config.ScannerDevice = device;
        _config.ScannerVid = vid;
        _config.ScannerPid = pid;
        _config.Save();
        Log.Write($"scanner dikenali: {device} (VID_{vid} PID_{pid})");
        ShowNotice("Scanner Dikenali",
            vid.Length == 4 ? $"VID_{vid} / PID_{pid}. Scan berikutnya akan tercatat." :
            "Perangkat dikenali. Scan berikutnya akan tercatat.", false);
    }

    private async Task TestConnectionAsync()
    {
        _statusItem.Text = "Status: menghubungkan...";
        try
        {
            var message = await _api.TestAsync();
            _statusItem.Text = "Login OK";
            ShowNotice("Koneksi OK", message, false);
        }
        catch (Exception ex)
        {
            _statusItem.Text = "Login gagal";
            ShowNotice("Koneksi Gagal", ex.Message, true);
        }
    }

    private async Task HandleScanAsync(string rawPayload)
    {
        var token = TokenExtractor.Extract(rawPayload);
        if (token.Length == 0) return;

        await _scanLock.WaitAsync();
        try
        {
            var now = DateTime.UtcNow;
            if (token == _lastToken && now - _lastTokenAt < TimeSpan.FromSeconds(2)) return;
            _lastToken = token;
            _lastTokenAt = now;

            Log.Write("scan: " + token);
            var result = await _api.RecordVisitAsync(token);
            ShowResult(result);
        }
        catch (Exception ex)
        {
            Log.Write($"scan {token} gagal: {ex.Message}");
            ShowNotice("Check-In Gagal", ex.Message, true);
        }
        finally
        {
            _scanLock.Release();
        }
    }

    private void ShowResult(VisitResult result)
    {
        var name = result.Member?.Name ?? "Member";
        var code = result.Member?.Code ?? "-";

        switch (result.Status)
        {
            case "not_found":
                SoundFx.PlayNotFound();
                ShowNotice("Kartu Tidak Dikenali", "QR/kode tidak ditemukan di database Costa Gym.", true);
                break;
            case "expired":
                SoundFx.PlayExpired();
                ShowNotice(
                    "Membership Expired: " + name,
                    $"{code} · Masa aktif berakhir {FormatDate(result.Member?.EndDate)} · Belum dicatat.",
                    true,
                    result.Member?.PhotoUrl);
                break;
            case "belum_aktif":
                SoundFx.PlayNotStarted();
                ShowNotice(
                    "Membership Belum Aktif: " + name,
                    $"{code} · Masa aktif mulai {FormatDate(result.Member?.StartDate)} · Belum dicatat.",
                    true,
                    result.Member?.PhotoUrl);
                break;
            case "already_checked_in":
                ShowNotice(
                    "Sudah Check-In Baru Saja: " + name,
                    $"{code} · Kunjungan dalam 60 detik terakhir · Total {result.TotalVisits}x.",
                    false,
                    result.Member?.PhotoUrl);
                break;
            default:
                SoundFx.PlaySuccess();
                ShowNotice(
                    "Check-In Berhasil: " + name,
                    $"{code} · Status {StatusText(result.MemberStatus)} · Total {result.TotalVisits}x kunjungan.",
                    false,
                    result.Member?.PhotoUrl);
                break;
        }
    }

    private void OpenSettings()
    {
        using var form = new SettingsForm(_config);
        if (form.ShowDialog() != DialogResult.OK) return;

        _config.Save();
        _api.Dispose();
        _api = new SupabaseApi(_config);
        _autoStartItem.Checked = AutoStart.IsEnabled();
        ShowNotice("Pengaturan Tersimpan", "Pengaturan diperbarui.", false);
        _ = WarmUpAsync();
    }

    private static void OpenLog()
    {
        try
        {
            if (!File.Exists(AppConfig.LogPath))
            {
                Directory.CreateDirectory(AppConfig.Dir);
                File.WriteAllText(AppConfig.LogPath, "");
            }
            Process.Start(new ProcessStartInfo(AppConfig.LogPath) { UseShellExecute = true });
        }
        catch (Exception ex)
        {
            Log.Write("buka log gagal: " + ex.Message);
        }
    }

    private void ExitApp()
    {
        if (_exiting) return;
        _exiting = true;
        Dispose();
        ExitThread();
    }

    private void ShowNotice(string title, string body, bool error, string? photoUrl = null)
    {
        Log.Write($"notif: {title} · {body}");
        Ui(() =>
        {
            _popup?.Close();
            _popup = new StatusPopup(title, body.Length > 180 ? body[..180] : body, error, photoUrl);
            _popup.FormClosed += (_, _) => _popup = null;
            _popup.Show();
        });
    }

    private void Ui(Action action)
    {
        if (_ui.InvokeRequired) _ui.BeginInvoke(action);
        else action();
    }

    private static string StatusText(string? status) => status switch
    {
        "expired" => "EXPIRED",
        "hampir_habis" => "HAMPIR HABIS",
        _ => "AKTIF",
    };

    private static string FormatDate(string? iso) =>
        DateTimeOffset.TryParse(iso, CultureInfo.InvariantCulture, DateTimeStyles.AssumeUniversal, out var value)
            ? value.ToLocalTime().ToString("dd MMM yyyy", CultureInfo.GetCultureInfo("id-ID"))
            : "-";

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _input?.Dispose();
            _popup?.Close();
            _popup?.Dispose();
            _notify.Visible = false;
            _notify.Dispose();
            _menu.Dispose();
            _ui.Dispose();
            _api.Dispose();
            _scanLock.Dispose();
        }
        base.Dispose(disposing);
    }
}

internal static class AutoStart
{
    private const string RunKey = @"Software\Microsoft\Windows\CurrentVersion\Run";
    private const string ValueName = "CostaGymScannerApiKeyTest";

    public static bool IsEnabled()
    {
        using var key = Registry.CurrentUser.OpenSubKey(RunKey);
        return key?.GetValue(ValueName) is string value && value.Length > 0;
    }

    public static void Set(bool enabled)
    {
        using var key = Registry.CurrentUser.CreateSubKey(RunKey);
        if (enabled) key.SetValue(ValueName, $"\"{Environment.ProcessPath}\"");
        else key.DeleteValue(ValueName, false);
    }
}

internal static class TrayIcon
{
    public static Icon Create()
    {
        using var bitmap = new Bitmap(32, 32);
        using (var g = Graphics.FromImage(bitmap))
        {
            g.SmoothingMode = System.Drawing.Drawing2D.SmoothingMode.AntiAlias;
            g.Clear(Color.Transparent);
            using var brush = new SolidBrush(Color.FromArgb(15, 118, 110)); // DESIGN.md Ocean Teal
            g.FillEllipse(brush, 3, 3, 26, 26);
            using var font = new Font("Segoe UI", 11f, FontStyle.Bold, GraphicsUnit.Pixel);
            using var white = new SolidBrush(Color.White);
            var size = g.MeasureString("CG", font);
            g.DrawString("CG", font, white, (32 - size.Width) / 2f, (32 - size.Height) / 2f);
        }
        return Icon.FromHandle(bitmap.GetHicon());
    }
}
