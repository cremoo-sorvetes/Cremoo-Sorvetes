using System;
using System.Diagnostics;
using System.IO;
using System.IO.Compression;
using System.Reflection;
using System.Windows.Forms;
using Microsoft.Win32;

internal static class Setup
{
    private static readonly string Root = Path.Combine(
        Environment.GetFolderPath(Environment.SpecialFolder.LocalApplicationData), "MooBerry");
    private static readonly string InstallDir = Path.Combine(Root, "PDV");
    private static readonly string Shortcut = Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.Programs), "MooBerry PDV.lnk");
    private const string Entry = @"Software\Microsoft\Windows\CurrentVersion\Uninstall\MooBerryPDV";

    [STAThread]
    private static void Main(string[] args)
    {
        try
        {
            bool uninstall = Array.IndexOf(args, "/uninstall") >= 0;
            bool silent = Array.IndexOf(args, "/silent") >= 0;
            var operation = uninstall ? "Desinstalar" : "Instalar";
            if (!silent && MessageBox.Show(operation + " o MooBerry PDV neste usuário do Windows?",
                "MooBerry PDV", MessageBoxButtons.YesNo, MessageBoxIcon.Question) != DialogResult.Yes) return;
            if (uninstall)
            {
                if (Directory.Exists(InstallDir)) Directory.Delete(InstallDir, true);
                if (File.Exists(Shortcut)) File.Delete(Shortcut);
                Registry.CurrentUser.DeleteSubKeyTree(Entry, false);
                if (!silent) MessageBox.Show("MooBerry PDV desinstalado.", "MooBerry PDV");
                return;
            }
            Directory.CreateDirectory(InstallDir);
            var executable = Path.Combine(InstallDir, "MooBerry-PDV.exe");
            using (var payload = Assembly.GetExecutingAssembly().GetManifestResourceStream("terminal.zip"))
            using (var zip = new ZipArchive(payload, ZipArchiveMode.Read))
                foreach (var file in zip.Entries) file.ExtractToFile(Path.Combine(InstallDir, file.Name), true);
            var setup = Path.Combine(Root, "Manutencao-PDV.exe");
            var source = Assembly.GetExecutingAssembly().Location;
            if (!String.Equals(source, setup, StringComparison.OrdinalIgnoreCase)) File.Copy(source, setup, true);
            var shell = Activator.CreateInstance(Type.GetTypeFromProgID("WScript.Shell"));
            var link = shell.GetType().InvokeMember("CreateShortcut", BindingFlags.InvokeMethod, null, shell, new object[] { Shortcut });
            link.GetType().InvokeMember("TargetPath", BindingFlags.SetProperty, null, link, new object[] { executable });
            link.GetType().InvokeMember("WorkingDirectory", BindingFlags.SetProperty, null, link, new object[] { InstallDir });
            link.GetType().InvokeMember("Save", BindingFlags.InvokeMethod, null, link, null);
            using (var entry = Registry.CurrentUser.CreateSubKey(Entry))
            {
                entry.SetValue("DisplayName", "MooBerry PDV");
                entry.SetValue("Publisher", "MooBerry Sorvetes");
                entry.SetValue("DisplayVersion", "1.0.0");
                entry.SetValue("DisplayIcon", executable);
                entry.SetValue("InstallLocation", InstallDir);
                entry.SetValue("UninstallString", "\"" + setup + "\" /uninstall");
            }
            if (!silent) Process.Start(executable);
        }
        catch (Exception)
        {
            Environment.ExitCode = 1;
            MessageBox.Show("Não foi possível concluir. Feche o MooBerry PDV e tente novamente.", "MooBerry PDV", MessageBoxButtons.OK, MessageBoxIcon.Error);
        }
    }
}
