// Bộ cài AirLabel DQNA (AirLabel_DQNA_CaiDat_<bản>.exe). Gói app nằm sẵn trong file exe (tài nguyên goi.zip).
// Cài cho người dùng hiện tại vào %LOCALAPPDATA%\AirLabel_DQNA (không cần quyền quản trị), tạo lối tắt,
// đăng ký mục gỡ cài đặt trong Settings > Apps. Dữ liệu DuLieu\ không bao giờ bị ghi đè.
// Chạy không giao diện (để thử tự động): AirLabel_DQNA_CaiDat.exe /im [/thu_muc=<đường dẫn>] [/khong_loi_tat]
using System;
using System.Collections.Generic;
using System.Drawing;
using System.IO;
using System.IO.Compression;
using System.Linq;
using System.Reflection;
using System.Text;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;

static class Setup
{
    public static string DefaultDir { get { return Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "AirLabel_DQNA"); } }

    static string Key(string root)
    {
        uint h = 2166136261;
        foreach (char c in root.ToLowerInvariant()) { h ^= c; h *= 16777619; }
        return h.ToString("x8");
    }

    static bool AppRunning(string dst)
    {
        using (Mutex m = new Mutex(false, "AirLabelDQNA_" + Key(dst)))
        {
            try { if (!m.WaitOne(0)) return true; }
            catch (AbandonedMutexException) { }
            m.ReleaseMutex();
            return false;
        }
    }

    public static void Install(string dst, bool shortcuts, Action<int, string> report)
    {
        dst = Path.GetFullPath(dst).TrimEnd('\\');
        if (AppRunning(dst)) throw new InvalidOperationException("AirLabel DQNA đang mở. Hãy đóng AirLabel DQNA rồi bấm Cài đặt lại.");
        Directory.CreateDirectory(dst);
        using (Stream s = Assembly.GetExecutingAssembly().GetManifestResourceStream("goi.zip"))
        using (ZipArchive z = new ZipArchive(s, ZipArchiveMode.Read))
        {
            List<ZipArchiveEntry> files = z.Entries.Where(e => e.Name != "").ToList();
            long total = Math.Max(1, files.Sum(e => e.Length)), done = 0;
            foreach (ZipArchiveEntry e in files)
            {
                string t = Path.GetFullPath(Path.Combine(dst, e.FullName.Replace('/', '\\')));
                if (!t.StartsWith(dst + "\\", StringComparison.OrdinalIgnoreCase)) continue;
                if (t.StartsWith(Path.Combine(dst, "DuLieu") + "\\", StringComparison.OrdinalIgnoreCase)) continue;
                Directory.CreateDirectory(Path.GetDirectoryName(t));
                try { e.ExtractToFile(t, true); }
                catch (IOException)
                {
                    throw new InvalidOperationException("Không ghi được " + e.FullName + ".\nAirLabel DQNA (bản cũ) có thể đang mở: hãy đóng nó rồi cài lại.");
                }
                done += e.Length;
                report((int)(done * 100 / total), e.FullName);
            }
        }
        Directory.CreateDirectory(Path.Combine(dst, "DuLieu"));
        string exe = Path.Combine(dst, "AirLabelDQNA.exe");
        if (shortcuts)
        {
            report(100, "Tạo lối tắt…");
            MakeShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "AirLabel DQNA.lnk"), exe, dst);
            MakeShortcut(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "AirLabel DQNA.lnk"), exe, dst);
            using (RegistryKey k = Registry.CurrentUser.CreateSubKey(@"Software\Microsoft\Windows\CurrentVersion\Uninstall\AirLabelDQNA"))
            {
                k.SetValue("DisplayName", "AirLabel DQNA");
                k.SetValue("DisplayVersion", PB.V);
                k.SetValue("Publisher", "AirLabel DQNA");
                k.SetValue("DisplayIcon", "\"" + exe + "\",0");
                k.SetValue("UninstallString", "\"" + exe + "\" --go");
                k.SetValue("InstallLocation", dst);
                k.SetValue("InstallDate", DateTime.Now.ToString("yyyyMMdd"));
                k.SetValue("NoModify", 1, RegistryValueKind.DWord);
                k.SetValue("NoRepair", 1, RegistryValueKind.DWord);
                long kb = new DirectoryInfo(dst).EnumerateFiles("*", SearchOption.AllDirectories)
                    .Where(f => !f.FullName.StartsWith(Path.Combine(dst, "DuLieu"), StringComparison.OrdinalIgnoreCase)).Sum(f => f.Length) / 1024;
                k.SetValue("EstimatedSize", (int)kb, RegistryValueKind.DWord);
            }
        }
    }

    static void MakeShortcut(string lnk, string exe, string dir)
    {
        Type t = Type.GetTypeFromProgID("WScript.Shell");
        dynamic sh = Activator.CreateInstance(t);
        dynamic l = sh.CreateShortcut(lnk);
        l.TargetPath = exe;
        l.Arguments = "";
        l.WorkingDirectory = dir;
        l.IconLocation = exe + ",0";
        l.Description = "AirLabel DQNA - gán nhãn ảnh vệ tinh sân bay";
        l.Save();
    }
}

class SetupForm : Form
{
    readonly ProgressBar bar;
    readonly Label status;
    readonly CheckBox desk;
    readonly Button go, cancel;
    bool done;

    public SetupForm()
    {
        Text = "Cài đặt AirLabel DQNA " + PB.V;
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        FormBorderStyle = FormBorderStyle.FixedDialog;
        MaximizeBox = false;
        StartPosition = FormStartPosition.CenterScreen;
        ClientSize = new Size(500, 250);
        Font = new Font("Segoe UI", 9.5f);
        BackColor = Color.White;

        PictureBox logo = new PictureBox { Left = 24, Top = 22, Width = 56, Height = 56, SizeMode = PictureBoxSizeMode.Zoom };
        try { logo.Image = new Icon(Icon, 64, 64).ToBitmap(); } catch { }
        Label title = new Label { Text = "AirLabel DQNA", Left = 94, Top = 20, AutoSize = true, Font = new Font("Segoe UI Semibold", 20f) };
        Label sub = new Label { Text = "Gán nhãn ảnh vệ tinh sân bay · phiên bản " + PB.V, Left = 97, Top = 60, AutoSize = true, ForeColor = Color.DimGray };
        Label where = new Label { Text = "Cài vào: " + Setup.DefaultDir, Left = 24, Top = 100, Width = 452, AutoEllipsis = true, ForeColor = Color.DimGray };
        desk = new CheckBox { Text = "Tạo lối tắt trên Desktop", Left = 24, Top = 124, AutoSize = true, Checked = true };
        bar = new ProgressBar { Left = 24, Top = 156, Width = 452, Height = 14, Visible = false };
        status = new Label { Left = 24, Top = 176, Width = 452, Height = 20, AutoEllipsis = true, ForeColor = Color.DimGray };
        go = new Button { Text = "Cài đặt", Left = 290, Top = 206, Width = 90, Height = 30 };
        cancel = new Button { Text = "Hủy", Left = 386, Top = 206, Width = 90, Height = 30, DialogResult = DialogResult.Cancel };
        Controls.AddRange(new Control[] { logo, title, sub, where, desk, bar, status, go, cancel });
        AcceptButton = go;
        CancelButton = cancel;
        go.Click += OnGo;
    }

    async void OnGo(object sender, EventArgs e)
    {
        if (done)
        {
            try { System.Diagnostics.Process.Start(new System.Diagnostics.ProcessStartInfo(Path.Combine(Setup.DefaultDir, "AirLabelDQNA.exe")) { WorkingDirectory = Setup.DefaultDir }); } catch { }
            Close();
            return;
        }
        go.Enabled = cancel.Enabled = desk.Enabled = false;
        bar.Visible = true;
        bool shortcuts = desk.Checked;
        try
        {
            await Task.Run(() => Setup.Install(Setup.DefaultDir, true, (p, f) =>
                BeginInvoke(new Action(() => { bar.Value = Math.Min(100, p); status.Text = f; }))));
            if (!shortcuts)
                try { File.Delete(Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory), "AirLabel DQNA.lnk")); } catch { }
            done = true;
            bar.Value = 100;
            status.Text = "Đã cài xong. Mở AirLabel DQNA từ Desktop hoặc Start Menu.";
            go.Text = "Mở AirLabel DQNA";
            cancel.Text = "Đóng";
        }
        catch (Exception ex)
        {
            bar.Visible = false;
            status.Text = "";
            MessageBox.Show(this, ex.Message, "Cài đặt AirLabel DQNA", MessageBoxButtons.OK, MessageBoxIcon.Warning);
        }
        go.Enabled = cancel.Enabled = true;
        desk.Enabled = !done;
    }
}

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        if (args.Contains("/im"))
        {
            string dir = args.Where(a => a.StartsWith("/thu_muc=")).Select(a => a.Substring(9)).FirstOrDefault() ?? Setup.DefaultDir;
            try { Setup.Install(dir, !args.Contains("/khong_loi_tat"), (p, f) => { }); return 0; }
            catch (Exception ex) { Console.Error.WriteLine(ex.Message); return 1; }
        }
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new SetupForm());
        return 0;
    }
}
