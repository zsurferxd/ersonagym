using System.IO;
using System.Net.Http;
using System.Windows.Media.Imaging;

namespace CostaGym.ScannerTray;

/// <summary>
/// Small always-on-top popup in the corner of the screen. Used instead of the Windows
/// balloon tip, which silently does nothing when notifications are muted by the OS.
/// </summary>
internal sealed class StatusPopup : Form
{
    private const int PopupWidth = 420;
    private const int PopupHeight = 150;

    private const int PopupDurationMs = 12000;

    private static readonly HttpClient Http = new() { Timeout = TimeSpan.FromSeconds(10) };

    private readonly System.Windows.Forms.Timer _timer = new() { Interval = PopupDurationMs };
    private readonly Label _titleLabel;
    private readonly Label _bodyLabel;
    private readonly PictureBox? _photo;

    public StatusPopup(string title, string body, bool error, string? photoUrl = null)
    {
        FormBorderStyle = FormBorderStyle.None;
        ShowInTaskbar = false;
        TopMost = true;
        StartPosition = FormStartPosition.Manual;
        BackColor = Color.White;
        Size = new Size(PopupWidth, PopupHeight);

        var accent = new Panel
        {
            Dock = DockStyle.Left,
            Width = 8,
            BackColor = error ? Color.FromArgb(185, 28, 28) : Color.FromArgb(15, 118, 110),
        };

        _titleLabel = new Label
        {
            Text = title,
            Font = new Font("Segoe UI", 10.5F, FontStyle.Bold),
            ForeColor = Color.FromArgb(23, 40, 44),
            AutoEllipsis = true,
        };

        _bodyLabel = new Label
        {
            Text = body,
            Font = new Font("Segoe UI", 9F),
            ForeColor = Color.FromArgb(60, 80, 84),
        };

        if (!string.IsNullOrWhiteSpace(photoUrl) && Uri.TryCreate(photoUrl, UriKind.Absolute, out _))
        {
            _photo = new PictureBox
            {
                Left = 20,
                Top = 26,
                Size = new Size(88, 88),
                SizeMode = PictureBoxSizeMode.Zoom,
                BackColor = Color.FromArgb(240, 244, 244),
                BorderStyle = BorderStyle.FixedSingle,
            };
            Controls.Add(_photo);
            _ = LoadPhotoAsync(photoUrl);
        }

        LayoutText(_photo != null);

        Controls.Add(accent);
        Controls.Add(_bodyLabel);
        Controls.Add(_titleLabel);

        var area = Screen.PrimaryScreen?.WorkingArea ?? SystemInformation.WorkingArea;
        Location = new Point(area.Right - Width - 16, area.Bottom - Height - 16);

        _timer.Tick += (_, _) => Close();
        _timer.Start();
        Click += (_, _) => Close();
        _titleLabel.Click += (_, _) => Close();
        _bodyLabel.Click += (_, _) => Close();
        if (_photo != null) _photo.Click += (_, _) => Close();
    }

    /// <summary>
    /// Member photos are WebP. GDI+ (PictureBox.LoadAsync) cannot decode WebP and throws
    /// via ImageAnimator, so download the bytes and decode through WIC (Windows built-in).
    /// </summary>
    private async Task LoadPhotoAsync(string url)
    {
        try
        {
            var bytes = await Http.GetByteArrayAsync(url);
            OnUi(() =>
            {
                try
                {
                    using var stream = new MemoryStream(bytes);
                    var frame = BitmapFrame.Create(stream, BitmapCreateOptions.None, BitmapCacheOption.OnLoad);
                    using var png = new MemoryStream();
                    var encoder = new PngBitmapEncoder();
                    encoder.Frames.Add(BitmapFrame.Create(frame));
                    encoder.Save(png);
                    png.Position = 0;
                    _photo!.Image = new Bitmap(png);
                    _timer.Stop();
                    _timer.Start();
                }
                catch (Exception ex)
                {
                    Log.Write("foto gagal didekode: " + ex.Message);
                    HidePhoto();
                }
            });
        }
        catch (Exception ex)
        {
            Log.Write("foto gagal diunduh: " + ex.Message);
            OnUi(HidePhoto);
        }
    }

    private void HidePhoto()
    {
        if (_photo == null) return;
        _photo.Visible = false;
        LayoutText(false);
    }

    private void OnUi(Action action)
    {
        if (IsDisposed) return;
        if (InvokeRequired)
        {
            if (IsHandleCreated) BeginInvoke(action);
            return;
        }
        action();
    }

    private void LayoutText(bool withPhoto)
    {
        var left = withPhoto ? 126 : 22;
        var width = PopupWidth - left - 16;

        _titleLabel.Left = left;
        _titleLabel.Top = withPhoto ? 18 : 26;
        _titleLabel.Width = width;
        _titleLabel.Height = 28;

        _bodyLabel.Left = left;
        _bodyLabel.Top = withPhoto ? 50 : 60;
        _bodyLabel.Width = width;
        _bodyLabel.Height = PopupHeight - _bodyLabel.Top - 16;
    }

    protected override bool ShowWithoutActivation => true;

    protected override CreateParams CreateParams
    {
        get
        {
            var cp = base.CreateParams;
            cp.ExStyle |= 0x08000000; // WS_EX_NOACTIVATE
            cp.ExStyle |= 0x00000080; // WS_EX_TOOLWINDOW (no taskbar/alt-tab entry)
            return cp;
        }
    }

    protected override void Dispose(bool disposing)
    {
        if (disposing)
        {
            _timer.Dispose();
            _photo?.Image?.Dispose();
            _photo?.Dispose();
        }
        base.Dispose(disposing);
    }
}
