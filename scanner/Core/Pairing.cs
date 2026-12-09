using System.Text.Json;
using System.Text.Json.Serialization;
using System.Text.RegularExpressions;

namespace Scanner.Core;

/// <summary>L'abbinamento del PC allo studio, salvato sul PC (D433). La credenziale non esce dal file.</summary>
public sealed record Pairing(
    [property: JsonPropertyName("servizio")] string Service,
    [property: JsonPropertyName("dispositivo")] string Device,
    [property: JsonPropertyName("nome")] string Name,
    [property: JsonPropertyName("studio")] string Studio,
    [property: JsonPropertyName("credenziale")] string Credential,
    [property: JsonPropertyName("abbinatoIl")] DateTimeOffset PairedAt);

/// <summary>
/// Il testo che l'amministratore copia da Strumenti, sezione «Scanner»: l'indirizzo del servizio,
/// «/abbina-scanner» e il codice dopo «#». Il programma si abbina solo ai servizi scritti nella sua
/// costruzione (ServiziConsentiti) e, per le prove, al computer stesso: un testo che porta altrove,
/// incollato per errore o per inganno, non abbina niente. Così nessuno, da fuori, può chiedere
/// scansioni allo scanner dello studio.
/// </summary>
public static partial class PairingText
{
    public const string Path = "/abbina-scanner";

    private const string NotTheText =
        "Il testo non è quello dell'abbinamento: lo copi di nuovo da Strumenti, sezione «Scanner», e lo incolli intero.";

    [GeneratedRegex("^[A-Za-z0-9_-]{43}$")]
    private static partial Regex Code();

    /// <summary>L'indirizzo del servizio (schema, nome e porta) e il codice; altrimenti un errore da mostrare.</summary>
    public static (Uri Service, string Code) Parse(string text, IReadOnlyCollection<string> allowedHosts)
    {
        if (!Uri.TryCreate(text.Trim(), UriKind.Absolute, out var uri)
            || uri.Scheme is not ("https" or "http")
            || uri.UserInfo.Length > 0
            || uri.Query.Length > 0
            || uri.AbsolutePath != Path
            || uri.Fragment.Length < 2
            || !Code().IsMatch(uri.Fragment[1..]))
            throw new ScanError("scelta", NotTheText);
        if (!uri.IsLoopback && uri.Scheme != "https")
            throw new ScanError("scelta", "Il servizio dello studio si raggiunge solo con una connessione cifrata (https).");
        if (!Allowed(uri, allowedHosts))
            throw new ScanError("scelta", $"Questo programma non si abbina a «{uri.Host}»: non è il servizio dello studio.");
        return (Origin(uri), uri.Fragment[1..]);
    }

    /// <summary>Il servizio è il computer stesso, oppure uno di quelli scritti nella costruzione, con https.</summary>
    public static bool Allowed(Uri service, IReadOnlyCollection<string> allowedHosts) =>
        service.IsLoopback
        || (service.Scheme == "https" && allowedHosts.Any(h => string.Equals(h, service.IdnHost, StringComparison.OrdinalIgnoreCase)));

    private static Uri Origin(Uri uri) => new(uri.GetLeftPart(UriPartial.Authority) + "/");
}

/// <summary>
/// L'abbinamento in un file nella cartella dei dati dell'utente del PC. Su Windows la cartella è già
/// solo sua; sul Mac e su Linux la cartella e il file si creano leggibili solo da lui.
/// </summary>
public sealed class PairingStore(string dir)
{
    private const UnixFileMode Private = UnixFileMode.UserRead | UnixFileMode.UserWrite;
    private static readonly JsonSerializerOptions Json = new() { WriteIndented = true };

    public string Dir => dir;

    public string FilePath => System.IO.Path.Combine(dir, "abbinamento.json");

    /// <summary>La cartella per difetto: per esempio %LOCALAPPDATA%\programma-per-lo-scanner su Windows.</summary>
    public static string DefaultDir(string name) =>
        System.IO.Path.Combine(UserDataDir(Environment.GetEnvironmentVariable, OperatingSystem.IsWindows(), OperatingSystem.IsMacOS()), name);

    /// <summary>
    /// La cartella dei dati dell'utente, la stessa che sceglie .NET: %LOCALAPPDATA% su Windows,
    /// ~/Library/Application Support sul Mac, $XDG_DATA_HOME se è un percorso assoluto o ~/.local/share su Linux.
    /// Si legge dalle variabili d'ambiente, come l'avvio automatico: l'API di .NET ha nel nome la parola
    /// del prodotto, che nel codice non si scrive. Senza le variabili, un errore che dice di usare --dati.
    /// </summary>
    public static string UserDataDir(Func<string, string?> env, bool windows, bool mac)
    {
        if (windows)
        {
            var local = env("LOCALAPPDATA");
            if (!string.IsNullOrEmpty(local)) return local;
            var profile = env("USERPROFILE");
            if (!string.IsNullOrEmpty(profile)) return System.IO.Path.Combine(profile, "AppData", "Local");
            throw new InvalidOperationException("Non trovo la cartella dei dati dell'utente (LOCALAPPDATA): avvia il programma con --dati CARTELLA.");
        }
        var home = env("HOME");
        if (string.IsNullOrEmpty(home) || home[0] != '/')
            throw new InvalidOperationException("Non trovo la cartella dell'utente (HOME): avvia il programma con --dati CARTELLA.");
        if (mac) return System.IO.Path.Combine(home, "Library", "Application Support");
        var data = env("XDG_DATA_HOME");
        return !string.IsNullOrEmpty(data) && data[0] == '/' ? data : System.IO.Path.Combine(home, ".local", "share");
    }

    /// <summary>L'abbinamento salvato, o niente; un file rovinato è un errore.</summary>
    public Pairing? Load()
    {
        if (!File.Exists(FilePath)) return null;
        using var stream = File.OpenRead(FilePath);
        var p = JsonSerializer.Deserialize<Pairing>(stream, Json);
        if (p is null || new[] { p.Service, p.Device, p.Name, p.Studio, p.Credential }.Any(string.IsNullOrWhiteSpace)
            || !Uri.TryCreate(p.Service, UriKind.Absolute, out _))
            throw new JsonException("Mancano dei dati dell'abbinamento.");
        return p;
    }

    /// <summary>Scrive prima un file nuovo e poi lo mette al posto del vecchio: mai un file a metà.</summary>
    public void Save(Pairing pairing)
    {
        if (OperatingSystem.IsWindows()) Directory.CreateDirectory(dir);
        else Directory.CreateDirectory(dir, Private | UnixFileMode.UserExecute);
        var temp = FilePath + ".nuovo";
        File.Delete(temp);
        var options = new FileStreamOptions { Mode = FileMode.CreateNew, Access = FileAccess.Write, Share = FileShare.None };
        if (!OperatingSystem.IsWindows()) options.UnixCreateMode = Private;
        using (var stream = new FileStream(temp, options)) JsonSerializer.Serialize(stream, pairing, Json);
        File.Move(temp, FilePath, overwrite: true);
    }

    public void Delete()
    {
        if (File.Exists(FilePath)) File.Delete(FilePath);
    }
}
