using System.IO;
using System.Media;
using System.Reflection;
using System.Runtime.InteropServices;
using System.Text;

namespace CostaGym.ScannerTray;

/// <summary>
/// Plays distinct check-in sound effects + Indonesian voice prompts through the Windows PC speaker:
/// - Active check-in: "ting-ting" + "Scan berhasil"
/// - Expired: "tet-toot" + "Member expired"
/// - Not started: "tet-toot" + "Member belum aktif"
/// - Unknown QR: "tet-toot" + "Harap scan ulang"
/// Supports optional custom audio overrides in %AppData%\CostaGymScanner\ (e.g. expired.wav / expired.mp3).
/// </summary>
internal static class SoundFx
{
    private static readonly object PlayLock = new();
    private static readonly HashSet<string> Extracted = new(StringComparer.OrdinalIgnoreCase);

    private static readonly byte[] ExpiredSfxWav = BuildBuzzerWav(
        (310.0, 150, 0.55, true),
        (0.0, 50, 0.0, false),
        (215.0, 320, 0.60, true)
    );

    private static readonly byte[] SuccessSfxWav = BuildBuzzerWav(
        (880.0, 75, 0.30, false),
        (0.0, 30, 0.0, false),
        (1174.66, 130, 0.32, false)
    );

    [DllImport("winmm.dll", CharSet = CharSet.Unicode)]
    private static extern int mciSendString(string command, StringBuilder? returnValue, int returnLength, IntPtr winHandle);

    public static void PlaySuccess() => PlayCueAsync("success", SuccessSfxWav);

    public static void PlayExpired() => PlayCueAsync("expired", ExpiredSfxWav);

    public static void PlayNotStarted() => PlayCueAsync("belum_aktif", ExpiredSfxWav);

    public static void PlayNotFound() => PlayCueAsync("not_found", ExpiredSfxWav);

    private static void PlayCueAsync(string cueName, byte[] sfxWav)
    {
        _ = Task.Run(() =>
        {
            lock (PlayLock)
            {
                try
                {
                    var customWav = Path.Combine(AppConfig.Dir, cueName + ".wav");
                    if (File.Exists(customWav))
                    {
                        using var customPlayer = new SoundPlayer(customWav);
                        customPlayer.PlaySync();
                        return;
                    }

                    using (var ms = new MemoryStream(sfxWav, writable: false))
                    using (var sfxPlayer = new SoundPlayer(ms))
                    {
                        sfxPlayer.PlaySync();
                    }

                    var voicePath = ResolveVoiceMp3Path(cueName);
                    if (!string.IsNullOrEmpty(voicePath))
                    {
                        PlayMp3Sync(voicePath);
                    }
                }
                catch (Exception ex)
                {
                    Log.Write($"sfx {cueName} gagal diputar: {ex.Message}");
                }
            }
        });
    }

    private static string? ResolveVoiceMp3Path(string cueName)
    {
        var customMp3 = Path.Combine(AppConfig.Dir, cueName + ".mp3");
        if (File.Exists(customMp3)) return customMp3;

        var cacheDir = Path.Combine(AppConfig.Dir, "audio");
        var cachedFile = Path.Combine(cacheDir, cueName + ".mp3");
        if (Extracted.Contains(cueName) && File.Exists(cachedFile) && new FileInfo(cachedFile).Length > 0)
            return cachedFile;

        var asm = Assembly.GetExecutingAssembly();
        var resourceName = $"CostaGym.ScannerTray.audio.{cueName}.mp3";
        using var stream = asm.GetManifestResourceStream(resourceName);
        if (stream == null) return null;

        Directory.CreateDirectory(cacheDir);
        var tmp = cachedFile + ".tmp";
        using (var fs = File.Create(tmp))
            stream.CopyTo(fs);
        File.Move(tmp, cachedFile, overwrite: true);
        Extracted.Add(cueName);
        return cachedFile;
    }

    private static void PlayMp3Sync(string filePath)
    {
        const string alias = "cgvoice";
        mciSendString($"close {alias}", null, 0, IntPtr.Zero);
        var openErr = mciSendString($"open \"{filePath}\" type mpegvideo alias {alias}", null, 0, IntPtr.Zero);
        if (openErr != 0) return;
        try
        {
            mciSendString($"play {alias} wait", null, 0, IntPtr.Zero);
        }
        finally
        {
            mciSendString($"close {alias}", null, 0, IntPtr.Zero);
        }
    }

    private static byte[] BuildBuzzerWav(params (double FreqHz, int DurationMs, double Volume, bool Harsh)[] segments)
    {
        const int sampleRate = 22050;
        var totalSamples = 0;
        foreach (var seg in segments)
            totalSamples += (int)(sampleRate * seg.DurationMs / 1000.0);

        var dataBytes = totalSamples * 2;
        using var ms = new MemoryStream(44 + dataBytes);
        using var bw = new BinaryWriter(ms);

        // Standard 16-bit mono PCM WAV header
        bw.Write("RIFF".ToCharArray());
        bw.Write(36 + dataBytes);
        bw.Write("WAVE".ToCharArray());
        bw.Write("fmt ".ToCharArray());
        bw.Write(16);
        bw.Write((short)1);
        bw.Write((short)1);
        bw.Write(sampleRate);
        bw.Write(sampleRate * 2);
        bw.Write((short)2);
        bw.Write((short)16);
        bw.Write("data".ToCharArray());
        bw.Write(dataBytes);

        foreach (var (freqHz, durationMs, volume, harsh) in segments)
        {
            var count = (int)(sampleRate * durationMs / 1000.0);
            var fade = Math.Min(count / 6, (int)(sampleRate * 0.015));

            for (var i = 0; i < count; i++)
            {
                if (freqHz <= 0 || volume <= 0)
                {
                    bw.Write((short)0);
                    continue;
                }

                var env = 1.0;
                if (fade > 0 && i < fade) env = (double)i / fade;
                else if (fade > 0 && i > count - fade) env = (double)(count - i) / fade;

                var t = (double)i / sampleRate;
                var phase = 2.0 * Math.PI * freqHz * t;
                var wave = harsh
                    ? (Math.Sin(phase) + 0.45 * Math.Sin(3.0 * phase) + 0.25 * Math.Sin(5.0 * phase)) / 1.7
                    : Math.Sin(phase);

                var sample = (short)Math.Clamp(wave * volume * env * short.MaxValue, short.MinValue, short.MaxValue);
                bw.Write(sample);
            }
        }

        return ms.ToArray();
    }
}
