namespace CostaGym.ScannerTray;

internal static class Program
{
    [STAThread]
    private static int Main(string[] args)
    {
        if (args.Contains("--selftest")) return SelfTest.Run(showPopup: !args.Contains("--quiet"));

        using var mutex = new Mutex(true, @"Local\CostaGymScannerTrayApiKeyTest", out var createdNew);
        if (!createdNew)
        {
            MessageBox.Show("Costa Gym Scanner (Uji Coba API Key) sudah berjalan di system tray.",
                "Costa Gym Scanner (API Key Test)", MessageBoxButtons.OK, MessageBoxIcon.Information);
            return 0;
        }

        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.SetUnhandledExceptionMode(UnhandledExceptionMode.CatchException);
        Application.ThreadException += (_, e) => Log.Write("ui error: " + e.Exception);

        try
        {
            Application.Run(new TrayApp());
            return 0;
        }
        catch (Exception ex)
        {
            Log.Write("fatal: " + ex);
            MessageBox.Show("Costa Gym Scanner berhenti karena error:\n" + ex.Message,
                "Costa Gym Scanner", MessageBoxButtons.OK, MessageBoxIcon.Error);
            return 1;
        }
    }
}

/// <summary>Offline check of the parsing logic shared with the web app. Run with --selftest.</summary>
internal static class SelfTest
{
    public static int Run(bool showPopup)
    {
        var failures = new List<string>();

        var cases = new (string Input, string Expected)[]
        {
            ("https://costagym.ersona.site/member/AbC234567890abcdefGHJK", "AbC234567890abcdefGHJK"),
            ("https://costagym.ersona.site/member/AbC234567890abcdefGHJK/", "AbC234567890abcdefGHJK"),
            ("https://costagym.ersona.site/?checkin=AbC234567890abcdefGHJK", "AbC234567890abcdefGHJK"),
            ("/member/AbC234567890abcdefGHJK", "AbC234567890abcdefGHJK"),
            ("  CST-001  ", "CST-001"),
            ("CST-001\r\n", "CST-001"),
        };

        foreach (var (input, expected) in cases)
        {
            var actual = TokenExtractor.Extract(input);
            if (actual != expected) failures.Add($"extract({input}) = '{actual}', expected '{expected}'");
        }

        if (ScannerInput.ToChar(0x41, false) != 'a') failures.Add("ToChar: A unshifted");
        if (ScannerInput.ToChar(0x41, true) != 'A') failures.Add("ToChar: A shifted");
        if (ScannerInput.ToChar(0x31, true) != '!') failures.Add("ToChar: 1 shifted");
        if (ScannerInput.ToChar(0xBD, true) != '_') failures.Add("ToChar: minus shifted");
        if (ScannerInput.NormalizeHex(" vid_1b4f ") != "1B4F") failures.Add("NormalizeHex");
        if (!ScannerInput.TryParseVidPid(@"\\?\HID#VID_1B4F&PID_9206&MI_00#7", out var vid, out var pid) ||
            vid != "1B4F" || pid != "9206")
            failures.Add("TryParseVidPid");

        if (!ScannerInput.TryParseVidPid(@"\\?\HID#VID_ABCD&PID_0001#8&1", out var v2, out var p2) ||
            v2 != "ABCD" || p2 != "0001")
            failures.Add("TryParseVidPid: arbitrary ids");

        var report = failures.Count == 0 ? "OK: semua self-test lulus." : string.Join(Environment.NewLine, failures);
        Log.Write("selftest: " + report);
        if (showPopup)
            MessageBox.Show(report, "Costa Gym Scanner self-test", MessageBoxButtons.OK,
                failures.Count == 0 ? MessageBoxIcon.Information : MessageBoxIcon.Error);
        return failures.Count == 0 ? 0 : 1;
    }
}
