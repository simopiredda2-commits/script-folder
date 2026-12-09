using System.Reflection;
using System.Text.Json;

namespace Scanner.App;

/// <summary>
/// Il marchio, scritto da packages/brand prima della costruzione (il nome del prodotto sta solo lì).
/// Senza, nelle prove, il programma si presenta solo come «Programma per lo scanner».
/// </summary>
public sealed record Brand(string? Product, string? Company)
{
    public const string Title = "Programma per lo scanner";

    /// <summary>Il nome per l'avvio automatico e per la scheda del browser.</summary>
    public string DisplayName => Product is null ? Title : $"{Product} – {Title.ToLowerInvariant()}";

    public static Brand Load()
    {
        using var stream = Resources.Open("marchio/marchio.json");
        if (stream is null) return new Brand(null, null);
        var json = JsonDocument.Parse(stream).RootElement;
        return new Brand(json.GetProperty("prodotto").GetString(), json.GetProperty("azienda").GetString());
    }

    /// <summary>
    /// I nomi di dominio dei servizi a cui il programma si abbina, scritti nella costruzione
    /// (ServiziConsentiti, D433) e separati da «;». Senza, solo il computer stesso, per le prove.
    /// </summary>
    public static IReadOnlyList<string> AllowedServices =>
        (typeof(Brand).Assembly.GetCustomAttributes<AssemblyMetadataAttribute>().FirstOrDefault(a => a.Key == "ServiziConsentiti")?.Value ?? "")
            .Split(';', StringSplitOptions.RemoveEmptyEntries | StringSplitOptions.TrimEntries);

    public static string Version =>
        typeof(Brand).Assembly.GetCustomAttribute<AssemblyInformationalVersionAttribute>()?.InformationalVersion.Split('+')[0] ?? "0.0.0";
}

/// <summary>I file inclusi nel programma: la pagina, il marchio, le licenze.</summary>
public static class Resources
{
    private static readonly Assembly Assembly = typeof(Resources).Assembly;
    private static readonly Dictionary<string, string> Names =
        Assembly.GetManifestResourceNames().ToDictionary(n => n.Replace('\\', '/'), n => n);

    public static Stream? Open(string name) =>
        Names.TryGetValue(name, out var real) ? Assembly.GetManifestResourceStream(real) : null;

    public static IEnumerable<string> List(string prefix) => Names.Keys.Where(n => n.StartsWith(prefix, StringComparison.Ordinal));
}
