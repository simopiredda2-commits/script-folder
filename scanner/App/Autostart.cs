using System.Runtime.Versioning;
using System.Security;
using System.Text;

namespace Scanner.App;

/// <summary>L'avvio del programma quando si accende il computer, con il parametro --avvio.</summary>
public interface IAutostart
{
    bool Available { get; }
    bool Enabled { get; }
    void Set(bool enabled);
}

public static class Autostart
{
    public const string Flag = "--avvio";
    /// <summary>L'etichetta dell'agente di macOS e il nome del file su Linux.</summary>
    public const string Label = "script.programma-scanner";

    public static IAutostart ForThisComputer(string name, string executable)
    {
        if (OperatingSystem.IsWindows()) return new WindowsAutostart(name, executable);
        // La cartella dell'utente su Mac e Linux: HOME, come la legge .NET.
        var home = Environment.GetEnvironmentVariable("HOME");
        if (string.IsNullOrEmpty(home)) return new NoAutostart();
        if (OperatingSystem.IsMacOS()) return new MacAutostart(Path.Combine(home, "Library", "LaunchAgents"), executable);
        if (OperatingSystem.IsLinux())
        {
            var config = Environment.GetEnvironmentVariable("XDG_CONFIG_HOME");
            return new LinuxAutostart(Path.Combine(string.IsNullOrEmpty(config) ? Path.Combine(home, ".config") : config, "autostart"), name, executable);
        }
        return new NoAutostart();
    }
}

public sealed class NoAutostart : IAutostart
{
    public bool Available => false;
    public bool Enabled => false;
    public void Set(bool enabled) => throw new PlatformNotSupportedException();
}

/// <summary>Windows: la voce del registro «Run» dell'utente, senza diritti di amministratore.</summary>
[SupportedOSPlatform("windows")]
public sealed class WindowsAutostart(string name, string executable) : IAutostart
{
    private const string Key = @"Software\Microsoft\Windows\CurrentVersion\Run";
    public string Command => $"\"{executable}\" {Autostart.Flag}";
    public bool Available => true;

    public bool Enabled
    {
        get
        {
            using var key = Microsoft.Win32.Registry.CurrentUser.OpenSubKey(Key);
            return key?.GetValue(name) as string == Command;
        }
    }

    public void Set(bool enabled)
    {
        using var key = Microsoft.Win32.Registry.CurrentUser.CreateSubKey(Key, writable: true);
        if (enabled) key.SetValue(name, Command);
        else key.DeleteValue(name, throwOnMissingValue: false);
    }
}

/// <summary>macOS: un agente dell'utente in ~/Library/LaunchAgents.</summary>
public sealed class MacAutostart(string directory, string executable) : IAutostart
{
    public string File => Path.Combine(directory, Autostart.Label + ".plist");
    public bool Available => true;
    public bool Enabled => System.IO.File.Exists(File) && System.IO.File.ReadAllText(File) == Plist();

    public string Plist() => $"""
        <?xml version="1.0" encoding="UTF-8"?>
        <!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
        <plist version="1.0">
        <dict>
          <key>Label</key>
          <string>{Autostart.Label}</string>
          <key>ProgramArguments</key>
          <array>
            <string>{SecurityElement.Escape(executable)}</string>
            <string>{Autostart.Flag}</string>
          </array>
          <key>RunAtLoad</key>
          <true/>
          <key>ProcessType</key>
          <string>Interactive</string>
        </dict>
        </plist>

        """;

    public void Set(bool enabled)
    {
        if (!enabled) { System.IO.File.Delete(File); return; }
        Directory.CreateDirectory(directory);
        System.IO.File.WriteAllText(File, Plist(), new UTF8Encoding(false));
    }
}

/// <summary>Linux (per le prove e per chi lo usa): un file .desktop nella cartella dell'avvio automatico.</summary>
public sealed class LinuxAutostart(string directory, string name, string executable) : IAutostart
{
    public string File => Path.Combine(directory, Autostart.Label + ".desktop");
    public bool Available => true;
    public bool Enabled => System.IO.File.Exists(File) && System.IO.File.ReadAllText(File) == Desktop();

    /// <summary>Le virgolette del campo Exec come vuole la specifica dei file .desktop.</summary>
    public static string Quote(string value)
    {
        var sb = new StringBuilder("\"");
        foreach (var c in value)
        {
            if (c is '"' or '`' or '$' or '\\') sb.Append('\\');
            sb.Append(c);
        }
        return sb.Append('"').ToString();
    }

    public string Desktop() =>
        "[Desktop Entry]\nType=Application\n" +
        $"Name={name.Replace("\n", " ")}\n" +
        $"Exec={Quote(executable)} {Autostart.Flag}\n" +
        "X-GNOME-Autostart-enabled=true\n";

    public void Set(bool enabled)
    {
        if (!enabled) { System.IO.File.Delete(File); return; }
        Directory.CreateDirectory(directory);
        System.IO.File.WriteAllText(File, Desktop(), new UTF8Encoding(false));
    }
}
