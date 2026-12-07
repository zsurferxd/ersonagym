using System.IO;
using System.Media;

namespace CostaGym.ScannerTray;

/// <summary>
/// Plays distinct check-in sound effects through the Windows PC speaker:
/// - Expired / Not Active / Unknown: unmistakable "tet-toot" warning buzzer
/// - Active check-in: short bright confirmation chime
/// Supports optional custom WAV overrides in %AppData%\CostaGymScanner\ (expired.wav / success.wav).
/// </summary>
internal static class SoundFx
{
    private static readonly byte[] ExpiredWav = BuildBuzzerWav(
        (310.0, 160, 0.55, true),
        (0.0, 55, 0.0, false),
        (215.0, 360, 0.60, true)
    );

    private static readonly byte[] SuccessWav = BuildBuzzerWav(
        (880.0, 75, 0.28, false),
        (0.0, 30, 0.0, false),
        (1174.66, 130, 0.30, false)
    );

    public static void PlayExpired() => PlayAsync("expired.wav", ExpiredWav);

    public static void PlaySuccess() => PlayAsync("success.wav", SuccessWav);

    private static void PlayAsync(string customFileName, byte[] fallbackWav)
    {
        _ = Task.Run(() =>
        {
            try
            {
                var customPath = Path.Combine(AppConfig.Dir, customFileName);
                if (File.Exists(customPath))
                {
                    using var player = new SoundPlayer(customPath);
                    player.PlaySync();
                    return;
                }

                using var ms = new MemoryStream(fallbackWav, writable: false);
                using var fallback = new SoundPlayer(ms);
                fallback.PlaySync();
            }
            catch (Exception ex)
            {
                Log.Write("sfx gagal diputar: " + ex.Message);
            }
        });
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
