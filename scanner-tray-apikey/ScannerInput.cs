using System.ComponentModel;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;

namespace CostaGym.ScannerTray;

/// <summary>Mirror of extractMemberToken() in src/utils/scannerService.js.</summary>
internal static class TokenExtractor
{
    public static string Extract(string rawInput)
    {
        var clean = (rawInput ?? "").Trim();
        if (clean.Length == 0) return "";

        if (clean.StartsWith("http://", StringComparison.OrdinalIgnoreCase) ||
            clean.StartsWith("https://", StringComparison.OrdinalIgnoreCase))
        {
            if (Uri.TryCreate(clean, UriKind.Absolute, out var uri))
            {
                var pathMatch = Regex.Match(uri.AbsolutePath, @"/member/([A-Za-z0-9_-]{8,64})/?$");
                if (pathMatch.Success) return pathMatch.Groups[1].Value;

                var query = uri.Query.TrimStart('?').Split('&', StringSplitOptions.RemoveEmptyEntries);
                foreach (var part in query)
                {
                    var pair = part.Split('=', 2);
                    if (pair.Length == 2 && (pair[0] == "checkin" || pair[0] == "card"))
                        return Uri.UnescapeDataString(pair[1]).Trim();
                }
            }
        }

        var slashMatch = Regex.Match(clean, @"/member/([A-Za-z0-9_-]{8,64})/?$");
        if (slashMatch.Success) return slashMatch.Groups[1].Value;

        return clean;
    }
}

internal static class NativeInput
{
    public const int WM_INPUT = 0x00FF;
    public const uint RID_INPUT = 0x10000003;
    public const uint RIDI_DEVICENAME = 0x20000007;
    public const uint RIDEV_INPUTSINK = 0x00000100;
    public const uint RIM_TYPEKEYBOARD = 1;

    public const int WH_KEYBOARD_LL = 13;
    public const int WM_KEYDOWN = 0x0100;
    public const int WM_SYSKEYDOWN = 0x0104;
    public const int WM_KEYUP = 0x0101;
    public const int WM_SYSKEYUP = 0x0105;
    public const int VK_RETURN = 0x0D;
    public const int VK_TAB = 0x09;
    public const uint LLKHF_INJECTED = 0x10;

    [StructLayout(LayoutKind.Sequential)]
    public struct RawInputDevice
    {
        public ushort UsagePage;
        public ushort Usage;
        public uint Flags;
        public IntPtr Target;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RawInputHeader
    {
        public uint Type;
        public uint Size;
        public IntPtr Device;
        public IntPtr WParam;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RawKeyboard
    {
        public ushort MakeCode;
        public ushort Flags;
        public ushort Reserved;
        public ushort VKey;
        public uint Message;
        public uint ExtraInformation;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct RawInputData
    {
        public RawInputHeader Header;
        public RawKeyboard Keyboard;
    }

    [StructLayout(LayoutKind.Sequential)]
    public struct KbdLlHookStruct
    {
        public uint VkCode;
        public uint ScanCode;
        public uint Flags;
        public uint Time;
        public IntPtr ExtraInfo;
    }

    public delegate IntPtr LowLevelKeyboardProc(int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool RegisterRawInputDevices(RawInputDevice[] devices, uint count, uint size);

    [DllImport("user32.dll", SetLastError = true)]
    public static extern uint GetRawInputData(IntPtr hRawInput, uint command, IntPtr pData, ref uint size, uint headerSize);

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "GetRawInputDeviceInfoW")]
    public static extern uint GetRawInputDeviceInfo(IntPtr hDevice, uint command, IntPtr pData, ref uint size);

    [DllImport("user32.dll", SetLastError = true, CharSet = CharSet.Unicode, EntryPoint = "SetWindowsHookExW")]
    public static extern IntPtr SetWindowsHookEx(int idHook, LowLevelKeyboardProc proc, IntPtr hMod, uint threadId);

    [DllImport("user32.dll", SetLastError = true)]
    [return: MarshalAs(UnmanagedType.Bool)]
    public static extern bool UnhookWindowsHookEx(IntPtr hook);

    [DllImport("user32.dll")]
    public static extern IntPtr CallNextHookEx(IntPtr hook, int nCode, IntPtr wParam, IntPtr lParam);

    [DllImport("user32.dll")]
    public static extern short GetAsyncKeyState(int vKey);

    [DllImport("kernel32.dll", CharSet = CharSet.Unicode)]
    public static extern IntPtr GetModuleHandle(string? name);
}

/// <summary>
/// Hidden window receiving WM_INPUT for every keyboard (RIDEV_INPUTSINK). Raw Input is the
/// only place Windows tells us which physical device produced a key.
/// </summary>
internal sealed class RawInputWindow : Form
{
    private readonly Action<IntPtr, int> _onKeyDown;

    public RawInputWindow(Action<IntPtr, int> onKeyDown)
    {
        _onKeyDown = onKeyDown;

        ShowInTaskbar = false;
        FormBorderStyle = FormBorderStyle.None;
        StartPosition = FormStartPosition.Manual;
        Location = new Point(-30000, -30000);
        Size = new Size(1, 1);

        _ = Handle;

        var device = new NativeInput.RawInputDevice
        {
            UsagePage = 0x01,
            Usage = 0x06,
            Flags = NativeInput.RIDEV_INPUTSINK,
            Target = Handle,
        };

        var size = (uint)Marshal.SizeOf<NativeInput.RawInputDevice>();
        if (!NativeInput.RegisterRawInputDevices(new[] { device }, 1, size))
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Gagal mendaftarkan Raw Input keyboard.");
    }

    protected override void SetVisibleCore(bool value) => base.SetVisibleCore(false);

    protected override void WndProc(ref Message m)
    {
        if (m.Msg == NativeInput.WM_INPUT) HandleRawInput(m.LParam);
        base.WndProc(ref m);
    }

    private void HandleRawInput(IntPtr rawInputHandle)
    {
        uint size = 0;
        uint headerSize = (uint)Marshal.SizeOf<NativeInput.RawInputHeader>();
        NativeInput.GetRawInputData(rawInputHandle, NativeInput.RID_INPUT, IntPtr.Zero, ref size, headerSize);
        if (size == 0) return;

        var buffer = Marshal.AllocHGlobal((int)size);
        try
        {
            if (NativeInput.GetRawInputData(rawInputHandle, NativeInput.RID_INPUT, buffer, ref size, headerSize) != size)
                return;

            var data = Marshal.PtrToStructure<NativeInput.RawInputData>(buffer);
            if (data.Header.Type != NativeInput.RIM_TYPEKEYBOARD) return;
            if (data.Keyboard.Message != NativeInput.WM_KEYDOWN && data.Keyboard.Message != NativeInput.WM_SYSKEYDOWN)
                return;

            _onKeyDown(data.Header.Device, data.Keyboard.VKey);
        }
        finally
        {
            Marshal.FreeHGlobal(buffer);
        }
    }
}

/// <summary>
/// Global keyboard hook + Raw Input device identification.
///
/// Raw Input tells us which physical keyboard produced a key, so only the learned scanner
/// is ever swallowed. The hook cannot see the device, but it does not need to: the scan's
/// first key is let through, Raw Input identifies it as the scanner, and from then on the
/// hook swallows the rest of the burst until Enter. Human typing is never suppressed,
/// however fast it is.
/// </summary>
internal sealed class ScannerInput : IDisposable
{
    private const int ActiveWindowMs = 500;    // scanner burst considered ongoing while keys arrive
    private const int PostScanTailMs = 80;     // swallow a trailing Enter/Tab release only
    private const int LookbackMs = 150;        // include the first scanner keys leaked before detection
    private const int BufferClearMs = 1500;
    private const int LearnWindowMs = 8000;
    private const int LearnBurstGapMs = 700;
    private const int LearnMinKeys = 6;
    private const int LearnMaxAverageMs = 60;  // one-time only: rejects human-speed bursts

    private readonly AppConfig _config;
    private readonly Action<string> _onScan;
    private readonly Action<string, string, string> _onDeviceDetected;
    private readonly RawInputWindow _window;
    private readonly NativeInput.LowLevelKeyboardProc _hookProc;
    private readonly IntPtr _hook;
    private readonly HashSet<int> _down = new();
    private readonly HashSet<int> _suppressedVk = new();
    private readonly Dictionary<IntPtr, string?> _deviceNames = new();
    private readonly List<(char Ch, long Ticks)> _chars = new();

    private long _activeUntilTicks;
    private long _scanStartTicks;
    private long _lastCharTicks;

    private bool _learning;
    private long _learnUntilTicks;
    private IntPtr _learnDevice;
    private int _learnCount;
    private long _learnFirstTicks;
    private long _learnLastTicks;

    public ScannerInput(AppConfig config, Action<string> onScan, Action<string, string, string> onDeviceDetected)
    {
        _config = config;
        _onScan = onScan;
        _onDeviceDetected = onDeviceDetected;

        _window = new RawInputWindow(OnRawKeyDown);
        _hookProc = HookCallback;
        _hook = NativeInput.SetWindowsHookEx(NativeInput.WH_KEYBOARD_LL, _hookProc, NativeInput.GetModuleHandle(null), 0);
        if (_hook == IntPtr.Zero)
            throw new Win32Exception(Marshal.GetLastWin32Error(), "Gagal memasang global keyboard hook.");
    }

    public bool ScannerConfigured =>
        (NormalizeHex(_config.ScannerVid).Length == 4 && NormalizeHex(_config.ScannerPid).Length == 4) ||
        _config.ScannerDevice.Length > 0;

    public void BeginLearn()
    {
        _learning = true;
        _learnUntilTicks = DateTime.UtcNow.AddMilliseconds(LearnWindowMs).Ticks;
        _learnDevice = IntPtr.Zero;
        _learnCount = 0;
        _learnFirstTicks = 0;
        _learnLastTicks = 0;
        _chars.Clear();
        _scanStartTicks = 0;
        _activeUntilTicks = 0;
    }

    /// <summary>Raw Input callback: identifies the device and arms suppression for its burst.</summary>
    private void OnRawKeyDown(IntPtr device, int vk)
    {
        var now = DateTime.UtcNow.Ticks;

        if (_learning)
        {
            Learn(device, vk, now);
            return;
        }

        if (!IsScannerDevice(device)) return;

        if (now >= _activeUntilTicks)
            _scanStartTicks = now - LookbackMs * TimeSpan.TicksPerMillisecond;

        _activeUntilTicks = now + ActiveWindowMs * TimeSpan.TicksPerMillisecond;
    }

    private void Learn(IntPtr device, int vk, long now)
    {
        if (now > _learnUntilTicks)
        {
            _learning = false;
            return;
        }

        var gap = now - _learnLastTicks;
        if (device != _learnDevice || gap > LearnBurstGapMs * TimeSpan.TicksPerMillisecond)
        {
            _learnDevice = device;
            _learnFirstTicks = now;
            _learnCount = 0;
        }

        _learnCount++;
        _learnLastTicks = now;

        if (vk == NativeInput.VK_RETURN && _learnCount >= LearnMinKeys)
        {
            var spanMs = (now - _learnFirstTicks) / TimeSpan.TicksPerMillisecond;
            if (spanMs > 0 && spanMs / _learnCount <= LearnMaxAverageMs)
            {
                _learning = false;
                var name = GetDeviceName(device) ?? "";
                if (TryGetVidPid(device, out var vid, out var pid) || name.Length > 0)
                {
                    _onDeviceDetected(name, vid, pid);
                    var token = CollectChars(_learnFirstTicks);
                    if (token.Length >= 3) _onScan(token);
                }
                else
                {
                    _onDeviceDetected("", "", "");
                }
            }
        }
    }

    private IntPtr HookCallback(int nCode, IntPtr wParam, IntPtr lParam)
    {
        if (nCode < 0) return NativeInput.CallNextHookEx(_hook, nCode, wParam, lParam);

        var message = wParam.ToInt32();
        var data = Marshal.PtrToStructure<NativeInput.KbdLlHookStruct>(lParam);
        if ((data.Flags & NativeInput.LLKHF_INJECTED) != 0)
            return NativeInput.CallNextHookEx(_hook, nCode, wParam, lParam);

        var vk = (int)data.VkCode;
        bool swallow;

        if (message == NativeInput.WM_KEYDOWN || message == NativeInput.WM_SYSKEYDOWN)
            swallow = OnKeyDown(vk);
        else if (message == NativeInput.WM_KEYUP || message == NativeInput.WM_SYSKEYUP)
            swallow = OnKeyUp(vk);
        else
            swallow = false;

        return swallow
            ? (IntPtr)1
            : NativeInput.CallNextHookEx(_hook, nCode, wParam, lParam);
    }

    private bool OnKeyUp(int vk)
    {
        _down.Remove(vk);
        return _suppressedVk.Remove(vk);
    }

    private bool OnKeyDown(int vk)
    {
        var now = DateTime.UtcNow;
        if (_down.Count > 0 && (now.Ticks - _lastCharTicks) / TimeSpan.TicksPerMillisecond > BufferClearMs)
            _down.Clear();

        var active = now.Ticks < _activeUntilTicks;

        // Auto-repeat (holding a key) is never part of a scan; don't gate scanner bursts if a prior keyup was lost (e.g. Win+L/UAC).
        if (!active && !_down.Add(vk)) return false;
        if (active) _down.Add(vk);

        // Track Shift synchronously inside the hook because swallowing VK_SHIFT/VK_LSHIFT/VK_RSHIFT
        // prevents Windows from updating GetAsyncKeyState(0x10) during fast HID scanner bursts.
        if (IsShiftKey(vk))
        {
            var suppressShift = active && _config.SuppressScannerKeys;
            return suppressShift && Swallow(vk);
        }

        if (_learning)
        {
            // Learning lets everything through; Enter is not added to the token buffer.
            if (vk != NativeInput.VK_RETURN && !IsModifier(vk))
            {
                var ch = ToChar(vk, IsShiftDown());
                if (ch is char c) AddChar(c, now);
            }
            return false;
        }

        if (vk == NativeInput.VK_RETURN || vk == NativeInput.VK_TAB)
        {
            HandleEnter(now, active);
            var swallowEnter = active && _config.SuppressScannerKeys && Swallow(vk);
            return swallowEnter;
        }

        if (!IsModifier(vk))
        {
            var ch = ToChar(vk, IsShiftDown());
            if (ch is char c) AddChar(c, now);
        }

        var suppress = active && _config.SuppressScannerKeys;
        return suppress && Swallow(vk);
    }

    private void AddChar(char ch, DateTime now)
    {
        if (_chars.Count > 0 && (now.Ticks - _lastCharTicks) / TimeSpan.TicksPerMillisecond > BufferClearMs)
            _chars.Clear();
        if (_chars.Count >= 512) _chars.Clear();

        _chars.Add((ch, now.Ticks));
        _lastCharTicks = now.Ticks;
    }

    private void HandleEnter(DateTime now, bool active)
    {
        if (!active)
        {
            _chars.Clear();
            _scanStartTicks = 0;
            return;
        }

        var start = _scanStartTicks > 0 ? _scanStartTicks : long.MinValue;
        var payload = CollectChars(start);
        _scanStartTicks = 0;
        _activeUntilTicks = 0;

        if (payload.Length >= 3) _onScan(payload);
    }

    private string CollectChars(long sinceTicks)
    {
        var token = new StringBuilder();
        foreach (var (ch, ticks) in _chars)
        {
            if (ticks >= sinceTicks) token.Append(ch);
        }

        _chars.Clear();
        return token.ToString().Trim();
    }

    private bool Swallow(int vk)
    {
        _suppressedVk.Add(vk);
        return true;
    }

    private bool IsScannerDevice(IntPtr device)
    {
        if (!ScannerConfigured) return false;

        if (TryGetVidPid(device, out var vid, out var pid))
            return vid == NormalizeHex(_config.ScannerVid) && pid == NormalizeHex(_config.ScannerPid);

        // Fallback for HID devices that expose no VID/PID in their raw device name.
        return _config.ScannerDevice.Length > 0 && GetDeviceName(device) == _config.ScannerDevice;
    }

    private bool TryGetVidPid(IntPtr device, out string vid, out string pid)
    {
        vid = "";
        pid = "";
        var name = GetDeviceName(device);
        return name != null && TryParseVidPid(name, out vid, out pid);
    }

    private string? GetDeviceName(IntPtr device)
    {
        if (_deviceNames.TryGetValue(device, out var cached)) return cached;

        string? name = null;
        uint size = 0;
        NativeInput.GetRawInputDeviceInfo(device, NativeInput.RIDI_DEVICENAME, IntPtr.Zero, ref size);
        if (size > 0)
        {
            var buffer = Marshal.AllocHGlobal((int)size * 2);
            try
            {
                if (NativeInput.GetRawInputDeviceInfo(device, NativeInput.RIDI_DEVICENAME, buffer, ref size) != uint.MaxValue)
                    name = Marshal.PtrToStringUni(buffer);
            }
            finally
            {
                Marshal.FreeHGlobal(buffer);
            }
        }

        _deviceNames[device] = name;
        return name;
    }

    private bool IsShiftDown() =>
        _down.Contains(0x10) || _down.Contains(0xA0) || _down.Contains(0xA1) ||
        (NativeInput.GetAsyncKeyState(0x10) & 0x8000) != 0;

    private static bool IsShiftKey(int vk) => vk is 0x10 or 0xA0 or 0xA1;

    private static bool IsModifier(int vk) =>
        vk is 0x10 or 0x11 or 0x12 or 0x14 or 0x5B or 0x5C || (vk >= 0xA0 && vk <= 0xA5);

    public void Dispose()
    {
        if (_hook != IntPtr.Zero) NativeInput.UnhookWindowsHookEx(_hook);
        _window.Dispose();
    }

    /// <summary>US-QWERTY virtual key to character, honouring Shift so card tokens keep their case.</summary>
    internal static char? ToChar(int vk, bool shift)
    {
        if (vk >= 0x41 && vk <= 0x5A) return (char)(shift ? vk : vk + 32);
        if (vk >= 0x30 && vk <= 0x39) return shift ? ")!@#$%^&*("[vk - 0x30] : (char)vk;
        if (vk >= 0x60 && vk <= 0x69) return (char)('0' + (vk - 0x60)); // numpad
        if (vk >= 0x6A && vk <= 0x6F) return "*+-./"[vk - 0x6A];

        return vk switch
        {
            0x20 => ' ',
            0xBA => shift ? ':' : ';',
            0xBB => shift ? '+' : '=',
            0xBC => shift ? '<' : ',',
            0xBD => shift ? '_' : '-',
            0xBE => shift ? '>' : '.',
            0xBF => shift ? '?' : '/',
            0xC0 => shift ? '~' : '`',
            0xDB => shift ? '{' : '[',
            0xDC => shift ? '|' : '\\',
            0xDD => shift ? '}' : ']',
            0xDE => shift ? '"' : '\'',
            0xE2 => '\\',
            _ => null,
        };
    }

    internal static string NormalizeHex(string value)
    {
        var clean = (value ?? "").Trim().ToUpperInvariant();
        if (clean.StartsWith("0X")) clean = clean[2..];
        clean = clean.Replace("VID_", "").Replace("PID_", "").Trim('&');
        return clean;
    }

    internal static bool TryParseVidPid(string deviceName, out string vid, out string pid)
    {
        vid = "";
        pid = "";
        var match = Regex.Match(deviceName, @"VID_([0-9A-Fa-f]{4})&PID_([0-9A-Fa-f]{4})");
        if (!match.Success) return false;
        vid = match.Groups[1].Value.ToUpperInvariant();
        pid = match.Groups[2].Value.ToUpperInvariant();
        return true;
    }
}
