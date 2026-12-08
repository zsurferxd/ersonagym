using System.Net.Http;
using System.Text;
using System.Text.Json;

namespace CostaGym.ScannerTray;

public sealed record MemberInfo(string Code, string Name, string? StartDate, string? EndDate, string? PhotoUrl);

public sealed record VisitResult(string Status, string? MemberStatus, int TotalVisits, MemberInfo? Member);

public sealed class SupabaseException : Exception
{
    public int StatusCode { get; }

    public SupabaseException(int statusCode, string message) : base(message)
    {
        StatusCode = statusCode;
    }
}

/// <summary>
/// Device API Key client calling the scanner-checkin Edge Function.
/// No user password or JWT login required; compatible with Cloudflare Turnstile on web login.
/// </summary>
public sealed class SupabaseApi : IDisposable
{
    private readonly AppConfig _config;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(20) };

    public SupabaseApi(AppConfig config) => _config = config;

    private string BaseUrl => _config.SupabaseUrl.TrimEnd('/');

    public async Task<string> TestAsync()
    {
        var body = JsonSerializer.Serialize(new { action = "ping" });
        var text = await PostAsync("/functions/v1/scanner-checkin", body);
        using var doc = JsonDocument.Parse(text);
        var deviceName = doc.RootElement.TryGetProperty("deviceName", out var dn) && dn.ValueKind == JsonValueKind.String
            ? dn.GetString()
            : "Perangkat Scanner";
        return $"Terhubung: {deviceName}";
    }

    public async Task<VisitResult> RecordVisitAsync(string tokenOrCode)
    {
        var body = JsonSerializer.Serialize(new { token_or_code = tokenOrCode, method = "qr", force = false });
        return ParseVisit(await PostAsync("/functions/v1/scanner-checkin", body));
    }

    private static VisitResult ParseVisit(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;

        var status = root.TryGetProperty("status", out var s) ? s.GetString() ?? "not_found" : "not_found";
        var memberStatus = root.TryGetProperty("member_status", out var ms) && ms.ValueKind == JsonValueKind.String
            ? ms.GetString()
            : null;
        var total = root.TryGetProperty("total_visits", out var t) && t.ValueKind == JsonValueKind.Number
            ? t.GetInt32()
            : 0;

        MemberInfo? member = null;
        if (root.TryGetProperty("member", out var m) && m.ValueKind == JsonValueKind.Object)
        {
            var code = m.TryGetProperty("member_code", out var c) ? c.GetString() ?? "" : "";
            var name = m.TryGetProperty("name", out var n) ? n.GetString() ?? "" : "";
            var start = m.TryGetProperty("start_date", out var st) ? st.GetString() : null;
            var end = m.TryGetProperty("end_date", out var e) ? e.GetString() : null;
            var photo = m.TryGetProperty("photo_url", out var p) && p.ValueKind == JsonValueKind.String
                ? p.GetString()
                : null;
            if (code.Length > 0 || name.Length > 0) member = new MemberInfo(code, name, start, end, photo);
        }

        return new VisitResult(status, memberStatus, total, member);
    }

    private async Task<string> PostAsync(string relativeUrl, string jsonBody)
    {
        var deviceKey = _config.DeviceApiKey.Trim();
        if (deviceKey.Length == 0)
            throw new SupabaseException(0, "Device API Key belum diisi di Pengaturan.");

        using var request = new HttpRequestMessage(HttpMethod.Post, BaseUrl + relativeUrl);
        request.Headers.TryAddWithoutValidation("x-scanner-key", deviceKey);
        request.Content = new StringContent(jsonBody, Encoding.UTF8, "application/json");

        using var response = await _http.SendAsync(request);
        var text = await response.Content.ReadAsStringAsync();
        if (!response.IsSuccessStatusCode)
            throw new SupabaseException((int)response.StatusCode, ExtractError(text));
        return text;
    }

    private static string ExtractError(string text)
    {
        try
        {
            using var doc = JsonDocument.Parse(text);
            foreach (var key in new[] { "error", "message", "msg" })
            {
                if (doc.RootElement.TryGetProperty(key, out var value) && value.ValueKind == JsonValueKind.String)
                {
                    var message = value.GetString();
                    if (!string.IsNullOrWhiteSpace(message)) return message!;
                }
            }
        }
        catch
        {
            // Fall through to raw body.
        }
        return string.IsNullOrWhiteSpace(text) ? "Permintaan ke server scanner gagal." : text.Trim();
    }

    public void Dispose()
    {
        _http.Dispose();
    }
}
