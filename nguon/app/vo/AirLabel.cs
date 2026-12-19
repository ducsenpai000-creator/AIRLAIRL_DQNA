// Vỏ app AirLabel DQNA (AirLabelDQNA.exe): cửa sổ Windows riêng dùng WebView2, không cần trình duyệt.
// - Bật máy chủ cục bộ của app (runtime\python.exe app\<bản>\app_server.py) và hiển thị giao diện trong cửa sổ.
// - Máy chủ thoát mã 75 (vừa cập nhật) -> mở lại ngay trong cửa sổ này bằng bản mới.
// - Đóng cửa sổ -> lưu nhãn đang sửa (hỏi nếu đang ở chế độ lưu thủ công), tắt máy chủ.
// - AirLabelDQNA.exe --go : gỡ app khỏi máy.
// Biên dịch bằng csc của .NET Framework 4.x (C# 5) trong dong_goi_app.py.
using System;
using System.Collections.Generic;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Linq;
using System.Net;
using System.Net.Sockets;
using System.Runtime.InteropServices;
using System.Text;
using System.Text.RegularExpressions;
using System.Threading;
using System.Threading.Tasks;
using System.Windows.Forms;
using Microsoft.Win32;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

static class G
{
    public static readonly string Root = Path.GetDirectoryName(Application.ExecutablePath);
    public static readonly string Data = Path.Combine(Root, "DuLieu");

    public static void Log(string s)
    {
        try
        {
            Directory.CreateDirectory(Data);
            File.AppendAllText(Path.Combine(Data, "nhat_ky.txt"), DateTime.Now.ToString("yyyy-MM-dd HH:mm:ss ") + s + "\r\n", new UTF8Encoding(false));
        }
        catch { }
    }

    public static string Key()
    {
        uint h = 2166136261;
        foreach (char c in Root.ToLowerInvariant()) { h ^= c; h *= 16777619; }
        return h.ToString("x8");
    }

    public static int Cmp(string a, string b)
    {
        int[] x = Regex.Matches(a ?? "", @"\d+").Cast<Match>().Select(m => int.Parse(m.Value)).ToArray();
        int[] y = Regex.Matches(b ?? "", @"\d+").Cast<Match>().Select(m => int.Parse(m.Value)).ToArray();
        for (int i = 0; i < Math.Max(x.Length, y.Length); i++)
        {
            int p = i < x.Length ? x[i] : 0, q = i < y.Length ? y[i] : 0;
            if (p != q) return p.CompareTo(q);
        }
        return 0;
    }

    // bản cao nhất đã cài xong; hien_tai.txt chỉ được chọn khi không cũ hơn
    public static string AppDir()
    {
        string apps = Path.Combine(Root, "app");
        if (!Directory.Exists(apps)) return null;
        string cur = "";
        try { cur = File.ReadAllText(Path.Combine(apps, "hien_tai.txt")).Trim(); } catch { }
        List<string> vers = Directory.GetDirectories(apps).Select(d => Path.GetFileName(d))
            .Where(n => Regex.IsMatch(n, @"^[0-9][0-9.]*$") && File.Exists(Path.Combine(apps, n, "app_server.py"))).ToList();
        if (vers.Count == 0) return null;
        vers.Sort(Cmp);
        string best = vers[vers.Count - 1];
        if (cur != "" && vers.Contains(cur) && Cmp(cur, best) >= 0) best = cur;
        return Path.Combine(apps, best);
    }

    public static bool DarkMode()
    {
        try
        {
            object v = Registry.GetValue(@"HKEY_CURRENT_USER\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize", "AppsUseLightTheme", 1);
            return v is int && (int)v == 0;
        }
        catch { return false; }
    }

    public static void OpenUrl(string uri)
    {
        if (uri != null && (uri.StartsWith("https://") || uri.StartsWith("http://")))
            try { Process.Start(new ProcessStartInfo(uri) { UseShellExecute = true }); } catch { }
    }
}

static class Program
{
    [STAThread]
    static int Main(string[] args)
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        if (args.Length > 0 && args[0] == "--go") return Uninstall.Run();

        bool first;
        Mutex mtx = new Mutex(true, "AirLabelDQNA_" + G.Key(), out first);
        EventWaitHandle ev = new EventWaitHandle(false, EventResetMode.AutoReset, "AirLabelDQNA_hien_" + G.Key());
        if (!first) { ev.Set(); return 0; }              // app đang mở: đưa cửa sổ đó lên trước

        foreach (string f in Directory.GetFiles(G.Root, "*.cu"))   // file vỏ cũ còn sót sau cập nhật
            try { File.Delete(f); } catch { }

        try { CoreWebView2Environment.GetAvailableBrowserVersionString(); }
        catch (Exception)
        {
            if (MessageBox.Show("Máy này thiếu Microsoft Edge WebView2 Runtime (Windows 10/11 cập nhật thường có sẵn).\n\nMở trang tải về của Microsoft?",
                    "AirLabel DQNA", MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
                G.OpenUrl("https://go.microsoft.com/fwlink/p/?LinkId=2124703");
            return 1;
        }
        Application.Run(new MainForm(ev));
        GC.KeepAlive(mtx);
        return 0;
    }
}

class MainForm : Form
{
    [DllImport("dwmapi.dll")]
    static extern int DwmSetWindowAttribute(IntPtr hwnd, int attr, ref int value, int size);

    readonly WebView2 web;
    readonly Label splash;
    readonly EventWaitHandle showEv;
    readonly bool dark = G.DarkMode();
    Process srv;
    int port;
    string ver = "";
    bool allowClose, closing, asking;
    int crashes;
    System.Windows.Forms.Timer closeTimer;

    public MainForm(EventWaitHandle ev)
    {
        showEv = ev;
        Color bg = dark ? Color.FromArgb(0x07, 0x07, 0x07) : Color.FromArgb(0xf4, 0xf4, 0xf4);
        Text = "AirLabel DQNA";
        try { Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath); } catch { }
        BackColor = bg;
        StartPosition = FormStartPosition.Manual;
        MinimumSize = new Size(960, 600);
        LoadBounds();
        splash = new Label
        {
            Dock = DockStyle.Fill, TextAlign = ContentAlignment.MiddleCenter, Text = "Đang mở AirLabel DQNA…",
            Font = new Font("Segoe UI", 15f), ForeColor = dark ? Color.FromArgb(0xa6, 0xa6, 0xa6) : Color.FromArgb(0x5a, 0x5a, 0x5a)
        };
        web = new WebView2 { Dock = DockStyle.Fill, Visible = false, DefaultBackgroundColor = bg };
        Controls.Add(web);
        Controls.Add(splash);
        Load += async (s, e) => await Init();
        FormClosing += OnClosing;
        FormClosed += (s, e) => { SaveBounds(); StopServer(); };
        Thread t = new Thread(() =>
        {
            while (showEv.WaitOne())
                try { BeginInvoke(new Action(BringUp)); } catch { return; }
        });
        t.IsBackground = true;
        t.Start();
    }

    protected override void OnHandleCreated(EventArgs e)
    {
        base.OnHandleCreated(e);
        int on = dark ? 1 : 0;
        try { DwmSetWindowAttribute(Handle, 20, ref on, 4); } catch { }   // thanh tiêu đề tối theo Windows
    }

    // ---------------- cửa sổ ----------------
    string BoundsFile { get { return Path.Combine(G.Data, "cua_so.txt"); } }

    void LoadBounds()
    {
        Rectangle wa = Screen.PrimaryScreen.WorkingArea;
        int w = Math.Min(1440, wa.Width), h = Math.Min(900, wa.Height);
        Bounds = new Rectangle(wa.X + (wa.Width - w) / 2, wa.Y + (wa.Height - h) / 2, w, h);
        bool max = true;
        try
        {
            int[] p = File.ReadAllText(BoundsFile).Split(',').Select(int.Parse).ToArray();
            Rectangle r = new Rectangle(p[0], p[1], p[2], p[3]);
            if (r.Width >= 600 && r.Height >= 400 && Screen.AllScreens.Any(sc => sc.WorkingArea.IntersectsWith(r))) Bounds = r;
            max = p[4] == 1;
        }
        catch { }
        if (max) WindowState = FormWindowState.Maximized;
    }

    void SaveBounds()
    {
        try
        {
            Rectangle r = WindowState == FormWindowState.Normal ? Bounds : RestoreBounds;
            Directory.CreateDirectory(G.Data);
            File.WriteAllText(BoundsFile, string.Join(",", new int[] { r.X, r.Y, r.Width, r.Height, WindowState == FormWindowState.Maximized ? 1 : 0 }));
        }
        catch { }
    }

    void BringUp()
    {
        if (WindowState == FormWindowState.Minimized) WindowState = FormWindowState.Normal;
        Show();
        TopMost = true; TopMost = false;
        Activate();
    }

    void ShowSplash(string text)
    {
        splash.Text = text;
        splash.Visible = true;
        splash.BringToFront();
        web.Visible = false;
    }

    void Fail(string msg)
    {
        G.Log("loi: " + msg.Replace("\n", " "));
        MessageBox.Show(this, msg, "AirLabel DQNA", MessageBoxButtons.OK, MessageBoxIcon.Error);
        allowClose = true;
        closing = true;
        Close();
    }

    // ---------------- máy chủ của app ----------------
    string Origin { get { return "http://127.0.0.1:" + port + "/"; } }

    static bool PortFree(int p)
    {
        try { TcpListener l = new TcpListener(IPAddress.Loopback, p); l.Start(); l.Stop(); return true; }
        catch { return false; }
    }

    static int PickPort()
    {
        // cổng cố định để địa chỉ trang không đổi giữa các lần mở; bận thì lấy cổng trống bất kỳ
        foreach (int p in new int[] { 47915, 47916, 47917, 47918, 47919 })
            if (PortFree(p)) return p;
        TcpListener l = new TcpListener(IPAddress.Loopback, 0);
        l.Start();
        int q = ((IPEndPoint)l.LocalEndpoint).Port;
        l.Stop();
        return q;
    }

    async Task<bool> StartServer()
    {
        string appDir = G.AppDir();
        if (appDir == null) return false;
        ver = Path.GetFileName(appDir);
        Text = "AirLabel DQNA " + ver;
        port = PickPort();
        Directory.CreateDirectory(G.Data);
        ProcessStartInfo psi = new ProcessStartInfo(Path.Combine(G.Root, "runtime", "python.exe"),
            "-I \"" + Path.Combine(appDir, "app_server.py") + "\" --port " + port + " --cha " + Process.GetCurrentProcess().Id);
        psi.WorkingDirectory = appDir;
        psi.UseShellExecute = false;
        psi.CreateNoWindow = true;
        psi.RedirectStandardError = true;
        psi.RedirectStandardOutput = true;
        psi.EnvironmentVariables.Remove("PYTHONHOME");
        psi.EnvironmentVariables.Remove("PYTHONPATH");
        Process p = new Process { StartInfo = psi, EnableRaisingEvents = true };
        string errLog = Path.Combine(G.Data, "may_chu_loi.txt");
        p.ErrorDataReceived += (s, e) =>
        {
            if (e.Data != null) try { File.AppendAllText(errLog, e.Data + "\r\n", new UTF8Encoding(false)); } catch { }
        };
        p.OutputDataReceived += (s, e) => { };
        p.Exited += OnServerExited;
        try { p.Start(); }
        catch (Exception ex) { G.Log("khong chay duoc python: " + ex.Message); return false; }
        p.BeginErrorReadLine();
        p.BeginOutputReadLine();
        srv = p;
        try { File.WriteAllText(Path.Combine(G.Data, "dang_chay.json"), "{\"port\": " + port + ", \"pid\": " + p.Id + "}"); } catch { }
        G.Log("mo app " + ver + " (AirLabelDQNA.exe) cong " + port);
        int prt = port;
        return await Task.Run(() =>
        {
            for (int i = 0; i < 300; i++)
            {
                if (p.HasExited) return false;
                try
                {
                    HttpWebRequest rq = (HttpWebRequest)WebRequest.Create("http://127.0.0.1:" + prt + "/api/al/info");
                    rq.Proxy = null;
                    rq.Timeout = 1000;
                    using (WebResponse r = rq.GetResponse()) return true;
                }
                catch { Thread.Sleep(100); }
            }
            return false;
        });
    }

    void OnServerExited(object sender, EventArgs e)
    {
        Process p = (Process)sender;
        int code = -1;
        try { code = p.ExitCode; } catch { }
        if (closing) return;
        try { BeginInvoke(new Action(() => ServerExited(p, code))); } catch { }
    }

    async void ServerExited(Process p, int code)
    {
        if (p != srv || closing) return;
        if (code == 75) G.Log("khoi dong lai sau cap nhat");
        else
        {
            G.Log("may chu dung bat ngo, ma " + code);
            if (++crashes > 3) { Fail("Máy chủ của AirLabel DQNA dừng nhiều lần liên tiếp.\nXem DuLieu\\may_chu_loi.txt."); return; }
        }
        ShowSplash(code == 75 ? "Đang mở bản AirLabel DQNA mới…" : "Đang khởi động lại AirLabel DQNA…");
        if (!await StartServer()) { Fail("Không khởi động lại được AirLabel.\nXem DuLieu\\may_chu_loi.txt."); return; }
        web.CoreWebView2.Navigate(Origin);
    }

    void StopServer()
    {
        closing = true;
        try { if (srv != null && !srv.HasExited) { srv.Kill(); srv.WaitForExit(3000); } } catch { }
        try { File.Delete(Path.Combine(G.Data, "dang_chay.json")); } catch { }
    }

    // ---------------- WebView2 ----------------
    async Task Init()
    {
        try
        {
            if (!await StartServer()) { Fail("Không khởi động được AirLabel.\nXem DuLieu\\may_chu_loi.txt."); return; }
            CoreWebView2Environment env = await CoreWebView2Environment.CreateAsync(null, Path.Combine(G.Data, "webview2"), new CoreWebView2EnvironmentOptions());
            await web.EnsureCoreWebView2Async(env);
            CoreWebView2 c = web.CoreWebView2;
            bool dev = Environment.GetEnvironmentVariable("AIRLABEL_DEV") == "1";
            CoreWebView2Settings st = c.Settings;
            st.AreDevToolsEnabled = dev;
            st.AreBrowserAcceleratorKeysEnabled = dev;     // không F5, Ctrl+P, Ctrl+F… như trình duyệt
            st.IsStatusBarEnabled = false;
            st.IsZoomControlEnabled = false;
            st.AreDefaultScriptDialogsEnabled = false;
            st.IsPasswordAutosaveEnabled = false;
            st.IsGeneralAutofillEnabled = false;
            c.ScriptDialogOpening += OnDialog;
            c.NewWindowRequested += (s, e) => { e.Handled = true; if (!e.Uri.StartsWith(Origin)) G.OpenUrl(e.Uri); };
            c.NavigationStarting += (s, e) =>
            {
                string u = e.Uri ?? "";
                if (u.StartsWith(Origin) || u.StartsWith("about:") || u.StartsWith("data:") || u.StartsWith("blob:")) return;
                e.Cancel = true;
                G.OpenUrl(u);                              // link ngoài mở bằng trình duyệt của máy
            };
            c.NavigationCompleted += (s, e) => { splash.Visible = false; web.Visible = true; web.Focus(); };
            c.ContextMenuRequested += OnContextMenu;
            c.WebMessageReceived += OnMessage;
            c.ProcessFailed += (s, e) =>
            {
                G.Log("webview2 loi: " + e.ProcessFailedKind);
                if (e.ProcessFailedKind != CoreWebView2ProcessFailedKind.BrowserProcessExited) try { c.Reload(); } catch { }
            };
            c.Navigate(Origin);
        }
        catch (Exception ex)
        {
            Fail("Không mở được cửa sổ AirLabel DQNA: " + ex.Message);
        }
    }

    void OnContextMenu(object sender, CoreWebView2ContextMenuRequestedEventArgs e)
    {
        // chỉ giữ các lệnh soạn chữ (cắt/chép/dán…), bỏ Back/Reload/Print/Inspect của trình duyệt
        HashSet<string> keep = new HashSet<string> { "cut", "copy", "paste", "pasteAndMatchStyle", "selectAll", "undo", "redo", "emoji" };
        IList<CoreWebView2ContextMenuItem> items = e.MenuItems;
        for (int i = items.Count - 1; i >= 0; i--)
            if (!keep.Contains(items[i].Name)) items.RemoveAt(i);
        if (items.Count == 0) e.Handled = true;
    }

    void OnDialog(object sender, CoreWebView2ScriptDialogOpeningEventArgs e)
    {
        CoreWebView2Deferral d = e.GetDeferral();
        BeginInvoke(new Action(() =>
        {
            try
            {
                if (e.Kind == CoreWebView2ScriptDialogKind.Alert)
                    MessageBox.Show(this, e.Message, "AirLabel DQNA", MessageBoxButtons.OK, MessageBoxIcon.Information);
                else if (e.Kind == CoreWebView2ScriptDialogKind.Confirm)
                {
                    if (MessageBox.Show(this, e.Message, "AirLabel DQNA", MessageBoxButtons.OKCancel, MessageBoxIcon.Question) == DialogResult.OK) e.Accept();
                }
                else if (e.Kind == CoreWebView2ScriptDialogKind.Prompt)
                {
                    string v = InputBox(e.Message, e.DefaultText);
                    if (v != null) { e.ResultText = v; e.Accept(); }
                }
                else e.Accept();                          // beforeunload: app tự lo việc lưu khi đóng
            }
            finally { d.Complete(); }
        }));
    }

    string InputBox(string msg, string def)
    {
        using (Form f = new Form())
        {
            f.Text = "AirLabel DQNA"; f.FormBorderStyle = FormBorderStyle.FixedDialog; f.MinimizeBox = f.MaximizeBox = false;
            f.StartPosition = FormStartPosition.CenterParent; f.ClientSize = new Size(420, 130); f.Font = new Font("Segoe UI", 9.5f);
            Label l = new Label { Text = msg, Left = 12, Top = 10, Width = 396, Height = 40 };
            TextBox t = new TextBox { Text = def ?? "", Left = 12, Top = 52, Width = 396 };
            Button ok = new Button { Text = "OK", DialogResult = DialogResult.OK, Left = 242, Top = 90, Width = 80 };
            Button no = new Button { Text = "Hủy", DialogResult = DialogResult.Cancel, Left = 328, Top = 90, Width = 80 };
            f.Controls.AddRange(new Control[] { l, t, ok, no });
            f.AcceptButton = ok; f.CancelButton = no;
            return f.ShowDialog(this) == DialogResult.OK ? t.Text : null;
        }
    }

    // ---------------- đóng cửa sổ: lưu trước rồi mới thoát ----------------
    void OnClosing(object sender, FormClosingEventArgs e)
    {
        if (allowClose || web.CoreWebView2 == null) { closing = true; return; }
        e.Cancel = true;
        if (asking) return;
        asking = true;
        StartCloseTimer();
        RunJs("(window.__alDong ? window.__alDong() : Promise.resolve('ok'))");
    }

    void RunJs(string promise)
    {
        try
        {
            web.CoreWebView2.ExecuteScriptAsync(promise + ".then(r => chrome.webview.postMessage('dong:' + r), () => chrome.webview.postMessage('dong:loi'))");
        }
        catch { FinishClose(); }
    }

    void StartCloseTimer()
    {
        if (closeTimer == null)
        {
            closeTimer = new System.Windows.Forms.Timer { Interval = 8000 };
            closeTimer.Tick += (s, e) => { G.Log("trang khong tra loi khi dong, thoat luon"); FinishClose(); };
        }
        closeTimer.Stop();
        closeTimer.Start();
    }

    void FinishClose()
    {
        if (closeTimer != null) closeTimer.Stop();
        allowClose = true;
        closing = true;
        Close();
    }

    void OnMessage(object sender, CoreWebView2WebMessageReceivedEventArgs e)
    {
        string m;
        try { m = e.TryGetWebMessageAsString(); } catch { return; }
        if (!asking) return;
        if (m == "dong:ok") { FinishClose(); return; }
        if (closeTimer != null) closeTimer.Stop();
        if (m == "dong:hoi")
        {
            DialogResult r = MessageBox.Show(this, "Ảnh đang mở có thay đổi chưa lưu.\n\nLưu trước khi thoát?", "AirLabel DQNA",
                MessageBoxButtons.YesNoCancel, MessageBoxIcon.Question);
            if (r == DialogResult.Yes) { StartCloseTimer(); RunJs("window.__alLuu()"); }
            else if (r == DialogResult.No) FinishClose();
            else asking = false;
        }
        else if (m == "dong:loi")
        {
            if (MessageBox.Show(this, "Không lưu được nhãn của ảnh đang mở.\n\nVẫn thoát AirLabel DQNA?", "AirLabel DQNA",
                    MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes) FinishClose();
            else asking = false;
        }
    }
}

static class Uninstall
{
    public const string RegKey = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\AirLabelDQNA";

    public static int Run()
    {
        if (MessageBox.Show("Gỡ AirLabel DQNA khỏi máy này?", "Gỡ AirLabel DQNA", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return 0;
        using (Mutex m = new Mutex(false, "AirLabelDQNA_" + G.Key()))
        {
            bool free;
            try { free = m.WaitOne(0); } catch (AbandonedMutexException) { free = true; }
            if (!free)
            {
                MessageBox.Show("AirLabel DQNA đang mở. Hãy đóng AirLabel DQNA rồi gỡ lại.", "Gỡ AirLabel DQNA", MessageBoxButtons.OK, MessageBoxIcon.Warning);
                return 1;
            }
            m.ReleaseMutex();
        }
        bool all = MessageBox.Show("Xóa luôn ảnh và nhãn đã gán trên máy này (thư mục DuLieu)?\n\n" +
                "Chọn No để giữ lại; cài lại AirLabel DQNA sẽ thấy lại dữ liệu cũ.\nGói đã xuất trong Documents\\AirLabel_DQNA_XuatRa luôn được giữ.",
                "Gỡ AirLabel DQNA", MessageBoxButtons.YesNo, MessageBoxIcon.Warning, MessageBoxDefaultButton.Button2) == DialogResult.Yes;
        foreach (string dir in new string[] {
                Environment.GetFolderPath(Environment.SpecialFolder.DesktopDirectory),
                Environment.GetFolderPath(Environment.SpecialFolder.Programs) })
            try { File.Delete(Path.Combine(dir, "AirLabel DQNA.lnk")); } catch { }
        try { Registry.CurrentUser.DeleteSubKeyTree(RegKey, false); } catch { }
        // xóa thư mục sau khi file exe này thoát
        string bat = Path.Combine(Path.GetTempPath(), "go_airlabel_" + G.Key() + ".bat");
        string r = G.Root;
        string body = "@echo off\r\nchcp 65001 >nul\r\nping -n 3 127.0.0.1 >nul\r\n" + (all
            ? "rmdir /s /q \"" + r + "\"\r\n"
            : "for /d %%d in (\"" + r + "\\*\") do if /i not \"%%~nxd\"==\"DuLieu\" rmdir /s /q \"%%d\"\r\n" +
              "for %%f in (\"" + r + "\\*\") do del /f /q \"%%f\"\r\n") + "del \"%~f0\"\r\n";
        File.WriteAllText(bat, body, new UTF8Encoding(false));      // đường dẫn có thể có dấu tiếng Việt
        MessageBox.Show("Đã gỡ AirLabel." + (all ? "" : "\nDữ liệu vẫn còn trong " + Path.Combine(r, "DuLieu") + "."), "Gỡ AirLabel DQNA",
            MessageBoxButtons.OK, MessageBoxIcon.Information);
        Process.Start(new ProcessStartInfo("cmd.exe", "/c \"" + bat + "\"") { CreateNoWindow = true, UseShellExecute = false, WindowStyle = ProcessWindowStyle.Hidden });
        return 0;
    }
}
