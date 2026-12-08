using System.Xml.Linq;
using Scanner.App;
using Xunit;

namespace Scanner.Tests;

public sealed class AvvioAutomaticoTests : IDisposable
{
    private readonly string _dir = Path.Combine(Path.GetTempPath(), "avvio-" + Guid.NewGuid().ToString("N"));

    public void Dispose()
    {
        if (Directory.Exists(_dir)) Directory.Delete(_dir, true);
    }

    [Fact]
    public void Linux_scrive_e_toglie_il_file_desktop()
    {
        var a = new LinuxAutostart(_dir, "Programma per lo scanner", "/opt/programma scanner/Scanner");
        Assert.False(a.Enabled);
        a.Set(true);
        Assert.True(a.Enabled);
        var text = File.ReadAllText(a.File);
        Assert.Contains("Exec=\"/opt/programma scanner/Scanner\" --avvio\n", text);
        Assert.Contains("Name=Programma per lo scanner\n", text);
        a.Set(false);
        Assert.False(File.Exists(a.File));
        Assert.False(a.Enabled);
    }

    [Theory]
    [InlineData("/a b/c", "\"/a b/c\"")]
    [InlineData("/a\"b/$c`d\\e", "\"/a\\\"b/\\$c\\`d\\\\e\"")]
    public void Linux_le_virgolette_del_campo_Exec(string path, string quoted) => Assert.Equal(quoted, LinuxAutostart.Quote(path));

    [Fact]
    public void Mac_scrive_un_agente_valido()
    {
        var a = new MacAutostart(_dir, "/Applications/Prova & Co.app/Contents/MacOS/Scanner");
        a.Set(true);
        Assert.True(a.Enabled);
        Assert.EndsWith("script.programma-scanner.plist", a.File);
        var doc = XDocument.Load(a.File, LoadOptions.None);
        var values = doc.Root!.Element("dict")!.Elements().ToList();
        string After(string key) => values.SkipWhile(e => e.Value != key).Skip(1).First().ToString(SaveOptions.DisableFormatting);
        Assert.Equal("<string>script.programma-scanner</string>", After("Label"));
        Assert.Equal("<true />", After("RunAtLoad"));
        var args = values.SkipWhile(e => e.Value != "ProgramArguments").Skip(1).First().Elements().Select(e => e.Value);
        Assert.Equal(["/Applications/Prova & Co.app/Contents/MacOS/Scanner", "--avvio"], args);
        a.Set(false);
        Assert.False(a.Enabled);
    }

    [Fact]
    public void Un_agente_diverso_non_conta_come_acceso()
    {
        var a = new MacAutostart(_dir, "/nuovo/Scanner");
        new MacAutostart(_dir, "/vecchio/Scanner").Set(true);
        Assert.False(a.Enabled);
    }

    [Fact]
    public void Il_sistema_giusto()
    {
        var a = Autostart.ForThisComputer("Programma per lo scanner", "/x/Scanner");
        Assert.True(a.Available);
        if (OperatingSystem.IsLinux()) Assert.IsType<LinuxAutostart>(a);
        if (OperatingSystem.IsMacOS()) Assert.IsType<MacAutostart>(a);
        if (OperatingSystem.IsWindows()) Assert.IsType<WindowsAutostart>(a);
    }

    [Fact]
    public void Windows_la_voce_del_registro()
    {
        if (!OperatingSystem.IsWindows()) return; // provata sui computer Windows delle prove su GitHub
        var name = "Prova del programma per lo scanner " + Guid.NewGuid().ToString("N");
        var a = new WindowsAutostart(name, @"C:\Programmi\Scanner\Scanner.exe");
        Assert.Equal("\"C:\\Programmi\\Scanner\\Scanner.exe\" --avvio", a.Command);
        try
        {
            Assert.False(a.Enabled);
            a.Set(true);
            Assert.True(a.Enabled);
            Assert.False(new WindowsAutostart(name, @"C:\Altro\Scanner.exe").Enabled);
        }
        finally
        {
            a.Set(false);
        }
        Assert.False(a.Enabled);
    }
}
