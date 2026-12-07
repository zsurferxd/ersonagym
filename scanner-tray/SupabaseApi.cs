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
/// Minimal Supabase client: username/password auth plus the single check-in RPC.
/// Mirrors src/repositories/authRepo.js and memberRepo.recordVisit().
/// </summary>
public sealed class SupabaseApi : IDisposable
{
    private readonly AppConfig _config;
    private readonly HttpClient _http = new() { Timeout = TimeSpan.FromSeconds(20) };
    private readonly SemaphoreSlim _authLock = new(1, 1);

    private string _accessToken = "";
    private string _refreshToken = "";
    private DateTimeOffset _expiresAt = DateTimeOffset.MinValue;

    public SupabaseApi(AppConfig config) => _config = config;

    private string BaseUrl => _config.SupabaseUrl.TrimEnd('/');

    public async Task<string> TestAsync()
    {
        var email = await LoginAsync();
        // A bogus token returns not_found only after the RPC passes the active-staff check,
        // so this validates login + role without writing a visit.
        await PostAsync(
            "/rest/v1/rpc/record_member_visit_by_token",
            _accessToken,
            JsonSerializer.Serialize(new { p_token_or_code = "__healthcheck__", p_method = "qr", p_force = false }));
        return $"Login berhasil: {email}";
    }

    public async Task<string> LoginAsync()
    {
        var username = _config.Username.Trim().ToLowerInvariant();
        if (username.Length == 0) throw new SupabaseException(0, "Username belum diisi di Pengaturan.");

        var email = username + "@costagym.local";
        var body = JsonSerializer.Serialize(new { email, password = _config.Password });
        var text = await PostAsync("/auth/v1/token?grant_type=password", null, body);
        ApplySession(text);
        return email;
    }

    public async Task<VisitResult> RecordVisitAsync(string tokenOrCode)
    {
        await EnsureSessionAsync();
        var body = JsonSerializer.Serialize(new { p_token_or_code = tokenOrCode, p_method = "qr", p_force = false });
        try
        {
            return ParseVisit(await PostAsync("/rest/v1/rpc/record_member_visit_by_token", _accessToken, body));
        }
        catch (SupabaseException ex) when (ex.StatusCode == 401 || ex.StatusCode == 403)
        {
            _accessToken = "";
            _refreshToken = "";
            await EnsureSessionAsync();
            return ParseVisit(await PostAsync("/rest/v1/rpc/record_member_visit_by_token", _accessToken, body));
        }
    }

    private async Task EnsureSessionAsync()
    {
        if (_accessToken.Length > 0 && DateTimeOffset.UtcNow < _expiresAt) return;

        await _authLock.WaitAsync();
        try
        {
            if (_accessToken.Length > 0 && DateTimeOffset.UtcNow < _expiresAt) return;

            if (_refreshToken.Length > 0)
            {
                try
                {
                    var body = JsonSerializer.Serialize(new { refresh_token = _refreshToken });
                    ApplySession(await PostAsync("/auth/v1/token?grant_type=refresh_token", null, body));
                    return;
                }
                catch (Exception ex)
                {
                    Log.Write("refresh token gagal, login ulang: " + ex.Message);
                    _refreshToken = "";
                }
            }

            await LoginAsync();
        }
        finally
        {
            _authLock.Release();
        }
    }

    private void ApplySession(string json)
    {
        using var doc = JsonDocument.Parse(json);
        var root = doc.RootElement;
        _accessToken = root.GetProperty("access_token").GetString() ?? "";
        _refreshToken = root.TryGetProperty("refresh_token", out var refresh) ? refresh.GetString() ?? "" : "";
        var expiresIn = root.TryGetProperty("expires_in", out var exp) && exp.ValueKind == JsonValueKind.Number
            ? exp.GetInt32()
            : 3600;
        _expiresAt = DateTimeOffset.UtcNow.AddSeconds(Math.Max(60, expiresIn - 60));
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

    private async Task<string> PostAsync(string relativeUrl, string? bearer, string? jsonBody)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, BaseUrl + relativeUrl);
        request.Headers.TryAddWithoutValidation("apikey", _config.SupabaseAnonKey);
        if (!string.IsNullOrEmpty(bearer))
            request.Headers.TryAddWithoutValidation("Authorization", "Bearer " + bearer);
        if (jsonBody != null)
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
            foreach (var key in new[] { "message", "msg", "error_description", "error" })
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
        return string.IsNullOrWhiteSpace(text) ? "Permintaan ke Supabase gagal." : text.Trim();
    }

    public void Dispose()
    {
        _http.Dispose();
        _authLock.Dispose();
    }
}
