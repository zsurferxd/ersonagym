using System.IO;
using System.Media;
using System.Reflection;
using System.Text;

namespace CostaGym.ScannerTray;

/// <summary>
/// Plays distinct check-in sound effects + Indonesian voice prompts through the Windows PC speaker
/// using pure PCM WAV + SoundPlayer (no MCI/DirectShow codec dependency):
/// - Active check-in: "ting-ting" + "Scan berhasil"
/// - Expired: "tet-toot" + "Member expired"
/// - Not started: "tet-toot" + "Member belum aktif"
/// - Unknown QR: "tet-toot" + "Harap scan ulang"
/// Supports optional custom WAV overrides in AppConfig.Dir (e.g. expired.wav).
/// </summary>
internal static class SoundFx
{
    private static readonly object PlayLock = new();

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

                    var asm = Assembly.GetExecutingAssembly();
                    var resourceName = $"CostaGym.ScannerTray.audio.{cueName}.wav";
                    using var voiceStream = asm.GetManifestResourceStream(resourceName);
                    if (voiceStream != null)
                    {
                        using var voicePlayer = new SoundPlayer(voiceStream);
                        voicePlayer.PlaySync();
                    }
                    else
                    {
                        Log.Write($"voice resource tidak ditemukan: {resourceName}");
                    }
                }
                catch (Exception ex)
                {
                    Log.Write($"sfx {cueName} gagal diputar: {ex.Message}");
                }
            }
        });
    }

    private static byte[] BuildBuzzerWav(params (double FreqHz, int DurationMs, double Gain, bool Harsh)[] segments)
    {
        const int sampleRate = 22050;
        var samples = new List<short>(sampleRate);

        foreach (var (freqHz, durationMs, gain, harsh) in segments)
        {
            var count = (int)(sampleRate * (durationMs / 1000.0));
            var fade = Math.Min(count / 8, (int)(sampleRate * 0.008));

            for (var i = 0; i < count; i++)
            {
                if (freqHz <= 0.0 || gain <= 0.0)
                {
                    samples.Add(0);
                    continue;
                }

                var t = i / (double)sampleRate;
                var phase = 2.0 * Math.PI * freqHz * t;
                var wave = harsh
                    ? (Math.Sin(phase) + 0.35 * Math.Sin(3.0 * phase) + 0.18 * Math.Sin(5.0 * phase)) / 1.53
                    : Math.Sin(phase);

                var env = 1.0;
                if (fade > 0)
                {
                    if (i < fade) env = i / (double)fade;
                    else if (i >= count - fade) env = (count - 1 - i) / (double)fade;
                }

                var v = Math.Clamp(wave * gain * env, -1.0, 1.0);
                samples.Add((short)(v * short.MaxValue));
            }
        }

        var dataBytes = samples.Count * 2;
        using var ms = new MemoryStream(44 + dataBytes);
        using var bw = new BinaryWriter(ms, Encoding.ASCII, leaveOpen: true);

        bw.Write(Encoding.ASCII.GetBytes("RIFF"));
        bw.Write(36 + dataBytes);
        bw.Write(Encoding.ASCII.GetBytes("WAVE"));
        bw.Write(Encoding.ASCII.GetBytes("fmt "));
        bw.Write(16);
        bw.Write((short)1);
        bw.Write((short)1);
        bw.Write(sampleRate);
        bw.Write(sampleRate * 2);
        bw.Write((short)2);
        bw.Write((short)16);
        bw.Write(Encoding.ASCII.GetBytes("data"));
        bw.Write(dataBytes);
        foreach (var s in samples) bw.Write(s);
        bw.Flush();
        return ms.ToArray();
    }
}
