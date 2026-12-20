using System;
using System.Diagnostics;
using System.Drawing;
using System.IO;
using System.Security.Cryptography;
using System.Text;
using System.Web.Script.Serialization;
using System.Windows.Forms;
using Microsoft.Web.WebView2.Core;
using Microsoft.Web.WebView2.WinForms;

internal sealed class TerminalWindow : Form
{
    private static readonly Uri ShopSite = new Uri("https://cremoo-sorvetes.vercel.app");
    private static readonly string AppData = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MooBerry", "TerminalData");
    private readonly WebView2 view = new WebView2 { Dock = DockStyle.Fill };
    private CoreWebView2Environment environment;

    [STAThread]
    private static void Main()
    {
        Application.EnableVisualStyles();
        Application.SetCompatibleTextRenderingDefault(false);
        Application.Run(new TerminalWindow());
    }

    private TerminalWindow()
    {
        Text = "MooBerry PDV";
        Icon = Icon.ExtractAssociatedIcon(Application.ExecutablePath);
        MinimumSize = new Size(820, 540);
        WindowState = FormWindowState.Maximized;
        BackColor = Color.FromArgb(59, 13, 91);
        Controls.Add(view);
        Shown += async (sender, args) =>
        {
            try
            {
                Directory.CreateDirectory(AppData);
                environment = await CoreWebView2Environment.CreateAsync(null, Path.Combine(AppData, "WebView"));
                await view.EnsureCoreWebView2Async(environment);
                Configure(view.CoreWebView2);
                view.CoreWebView2.NavigationStarting += (source, nav) =>
                {
                    if (!IsStore(nav.Uri)) nav.Cancel = true;
                };
                view.CoreWebView2.NavigationCompleted += (source, nav) =>
                {
                    if (!nav.IsSuccess && nav.WebErrorStatus != CoreWebView2WebErrorStatus.OperationCanceled &&
                        MessageBox.Show("Não foi possível conectar ao MooBerry. Tentar novamente?", Text,
                            MessageBoxButtons.RetryCancel, MessageBoxIcon.Warning) == DialogResult.Retry)
                        view.CoreWebView2.Reload();
                };
                view.CoreWebView2.WebMessageReceived += (source, message) =>
                {
                    if (!IsStore(message.Source)) return;
                    string action;
                    try { action = message.TryGetWebMessageAsString(); }
                    catch (ArgumentException) { return; }
                    if (action == "quick-assist")
                    {
                        var quickAssist = Path.Combine(Environment.SystemDirectory, "QuickAssist.exe");
                        try
                        {
                            if (File.Exists(quickAssist)) Process.Start(quickAssist);
                            else Process.Start(new ProcessStartInfo("explorer.exe",
                                @"shell:AppsFolder\MicrosoftCorporationII.QuickAssist_8wekyb3d8bbwe!App"));
                        }
                        catch (Exception)
                        {
                            MessageBox.Show("Abra a Assistência Rápida com Win + Ctrl + Q.", Text);
                        }
                    }
                };
                view.CoreWebView2.NewWindowRequested += OpenWindow;
                var serializer = new JavaScriptSerializer();
                var terminal = new { key = DeviceKey(), label = Environment.MachineName };
                await view.CoreWebView2.AddScriptToExecuteOnDocumentCreatedAsync(
                    "if (window === top && location.origin === " + serializer.Serialize(ShopSite.GetLeftPart(UriPartial.Authority)) +
                    ") Object.defineProperty(window, 'mooberryTerminal', { value: Object.freeze(" +
                    serializer.Serialize(terminal) + ") });");
                view.Source = new Uri(ShopSite, "/#/pos");
            }
            catch (WebView2RuntimeNotFoundException)
            {
                if (MessageBox.Show("Instale o Microsoft Edge WebView2 Runtime e abra o PDV novamente. Abrir o site da Microsoft?",
                    Text, MessageBoxButtons.YesNo, MessageBoxIcon.Warning) == DialogResult.Yes)
                    Process.Start("https://developer.microsoft.com/microsoft-edge/webview2/");
                Close();
            }
            catch (Exception)
            {
                MessageBox.Show("Não foi possível iniciar o MooBerry PDV.", Text, MessageBoxButtons.OK, MessageBoxIcon.Error);
                Close();
            }
        };
    }

    private static string DeviceKey()
    {
        var path = Path.Combine(AppData, "terminal.dat");
        if (File.Exists(path))
            return Encoding.UTF8.GetString(ProtectedData.Unprotect(File.ReadAllBytes(path), null, DataProtectionScope.CurrentUser));
        var proof = new byte[32];
        using (var random = RandomNumberGenerator.Create()) random.GetBytes(proof);
        var key = Guid.NewGuid().ToString("N") + "." + BitConverter.ToString(proof).Replace("-", "").ToLowerInvariant();
        File.WriteAllBytes(path, ProtectedData.Protect(Encoding.UTF8.GetBytes(key), null, DataProtectionScope.CurrentUser));
        return key;
    }

    private static bool IsStore(string value)
    {
        Uri uri;
        return Uri.TryCreate(value, UriKind.Absolute, out uri) && uri.Scheme == ShopSite.Scheme &&
            uri.Host == ShopSite.Host && uri.Port == ShopSite.Port;
    }

    private static void Configure(CoreWebView2 browser)
    {
        browser.Settings.AreDevToolsEnabled = false;
        browser.Settings.AreDefaultContextMenusEnabled = false;
        browser.Settings.IsStatusBarEnabled = false;
        browser.Settings.AreHostObjectsAllowed = false;
    }

    private async void OpenWindow(object sender, CoreWebView2NewWindowRequestedEventArgs request)
    {
        request.Handled = true;
        if (!request.IsUserInitiated) return;
        if (request.Uri != "about:blank" && !String.IsNullOrEmpty(request.Uri))
        {
            Uri target;
            if (Uri.TryCreate(request.Uri, UriKind.Absolute, out target) && target.Scheme == "https")
                Process.Start(new ProcessStartInfo(target.AbsoluteUri) { UseShellExecute = true });
            return;
        }
        var deferral = request.GetDeferral();
        {
            Form preview = null;
            try
            {
                preview = new Form { Text = "Impressão MooBerry", Width = 850, Height = 680, Owner = this };
                var web = new WebView2 { Dock = DockStyle.Fill };
                var print = new Button { Text = "Imprimir", Dock = DockStyle.Top, Height = 35 };
                preview.Controls.Add(web);
                preview.Controls.Add(print);
                await web.EnsureCoreWebView2Async(environment);
                var sub = web.CoreWebView2;
                Configure(sub);
                sub.NavigationStarting += (source, nav) =>
                {
                    if (nav.Uri != "about:blank" && !nav.Uri.StartsWith("blob:" + ShopSite.GetLeftPart(UriPartial.Authority) + "/", StringComparison.Ordinal))
                        nav.Cancel = true;
                };
                sub.WindowCloseRequested += (source, args) => preview.Close();
                print.Click += (source, args) => sub.ShowPrintUI(CoreWebView2PrintDialogKind.Browser);
                request.NewWindow = sub;
                preview.Show();
            }
            catch (Exception)
            {
                if (preview != null) preview.Close();
            }
            finally { deferral.Complete(); }
        }
    }
}
