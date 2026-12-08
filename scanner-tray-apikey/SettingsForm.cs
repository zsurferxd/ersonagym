namespace CostaGym.ScannerTray;

internal sealed class SettingsForm : Form
{
    private readonly AppConfig _config;
    private readonly TextBox _url;
    private readonly TextBox _deviceKey;
    private readonly CheckBox _suppress;
    private readonly Button _test;
    private int _y = 14;

    public SettingsForm(AppConfig config)
    {
        _config = config;

        Text = "Pengaturan Costa Gym Scanner (Uji Coba API Key)";
        FormBorderStyle = FormBorderStyle.FixedDialog;
        StartPosition = FormStartPosition.CenterScreen;
        MaximizeBox = false;
        MinimizeBox = false;
        ClientSize = new Size(580, 260);
        Font = new Font("Segoe UI", 9F);

        _url = AddField("Supabase URL", config.SupabaseUrl);
        _deviceKey = AddField("Device API Key (cgsk_...)", config.DeviceApiKey, password: true);

        var hint = new Label
        {
            Text = "Versi uji coba Device API Key (tanpa login username/password). Setelah simpan: klik kanan ikon CG > " +
                   "\"Kenali scanner\", lalu scan 1 kartu.",
            Left = 16, Top = _y, Width = 548, Height = 40, AutoSize = false,
            ForeColor = Color.FromArgb(91, 114, 119),
        };
        Controls.Add(hint);
        _y += 44;

        _suppress = new CheckBox
        {
            Text = "Tahan (suppress) ketikan dari scanner agar tidak masuk ke aplikasi lain",
            Left = 16, Top = _y, Width = 548, Checked = config.SuppressScannerKeys,
        };
        Controls.Add(_suppress);

        _test = new Button { Text = "Tes Koneksi", Left = 16, Top = ClientSize.Height - 46, Width = 110, Height = 30 };
        _test.Click += OnTestClick;
        Controls.Add(_test);

        var cancel = new Button
        {
            Text = "Batal", Left = ClientSize.Width - 200, Top = ClientSize.Height - 46,
            Width = 84, Height = 30, DialogResult = DialogResult.Cancel,
        };
        var ok = new Button
        {
            Text = "Simpan", Left = ClientSize.Width - 104, Top = ClientSize.Height - 46,
            Width = 84, Height = 30,
        };
        ok.Click += OnSaveClick;
        Controls.Add(cancel);
        Controls.Add(ok);

        AcceptButton = ok;
        CancelButton = cancel;
    }

    private void AddLabel(string text, int left)
    {
        Controls.Add(new Label { Text = text, Left = left, Top = _y, AutoSize = true });
    }

    private TextBox AddField(string label, string value, bool password = false)
    {
        AddLabel(label, 16);
        _y += 20;
        var box = new TextBox
        {
            Text = value, Left = 16, Top = _y, Width = ClientSize.Width - 32,
            UseSystemPasswordChar = password,
        };
        Controls.Add(box);
        _y += 30;
        return box;
    }

    private void OnSaveClick(object? sender, EventArgs e)
    {
        var url = _url.Text.Trim().TrimEnd('/');
        if (!Uri.TryCreate(url, UriKind.Absolute, out var uri) ||
            (uri.Scheme != Uri.UriSchemeHttp && uri.Scheme != Uri.UriSchemeHttps))
        {
            Warn("Supabase URL harus diawali http:// atau https://");
            return;
        }
        if (_deviceKey.Text.Trim().Length < 16)
        {
            Warn("Device API Key wajib diisi (minimal 16 karakter).");
            return;
        }

        _config.SupabaseUrl = url;
        _config.DeviceApiKey = _deviceKey.Text.Trim();
        _config.SuppressScannerKeys = _suppress.Checked;

        DialogResult = DialogResult.OK;
        Close();
    }

    private async void OnTestClick(object? sender, EventArgs e)
    {
        _test.Enabled = false;
        try
        {
            var probe = new AppConfig
            {
                SupabaseUrl = _url.Text.Trim().TrimEnd('/'),
            };
            probe.DeviceApiKey = _deviceKey.Text.Trim();

            using var api = new SupabaseApi(probe);
            var message = await api.TestAsync();
            MessageBox.Show(this, message, "Koneksi OK", MessageBoxButtons.OK, MessageBoxIcon.Information);
        }
        catch (Exception ex)
        {
            MessageBox.Show(this, ex.Message, "Koneksi gagal", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        finally
        {
            _test.Enabled = true;
        }
    }

    private void Warn(string message) =>
        MessageBox.Show(this, message, "Validasi", MessageBoxButtons.OK, MessageBoxIcon.Warning);
}
