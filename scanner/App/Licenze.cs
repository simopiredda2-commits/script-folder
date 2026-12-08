using System.Runtime.InteropServices;
using System.Text.Json;

namespace Scanner.App;

/// <summary>
/// I componenti di terze parti di questo programma, con le loro licenze, per la pagina: dal registro
/// licenze.json, solo quelli che entrano nel programma per questo sistema. Il runtime .NET è quello del
/// sistema per cui il programma è costruito; NAPS2.Worker.exe e quello che contiene ci sono solo su Windows.
/// </summary>
public static class Licences
{
    public sealed record Entry(string Nome, string Versione, string Licenza, string Copyright, string? Nota);

    public const string InWorker = "dentro NAPS2.Worker.exe, per gli scanner TWAIN";
    public const string Runtime = "runtime .NET, incluso nel programma";

    public static IReadOnlyList<Entry> ForThisComputer() =>
        For(RuntimeInformation.RuntimeIdentifier, OperatingSystem.IsWindows());

    public static IReadOnlyList<Entry> For(string runtimeIdentifier, bool windows)
    {
        using var stream = Resources.Open("licenze.json") ?? throw new InvalidOperationException("Manca licenze.json");
        using var doc = JsonDocument.Parse(stream);
        var root = doc.RootElement;
        var found = new List<Entry>();
        foreach (var p in root.GetProperty("pacchetti").EnumerateArray())
        {
            if (Flag(p, "prove")) continue;
            var worker = Flag(p, "solo-nel-worker");
            if (!worker || windows) found.Add(Make(p, worker ? InWorker : null));
        }
        if (windows)
            foreach (var p in root.GetProperty("progetti").EnumerateArray()) found.Add(Make(p, InWorker));
        foreach (var p in root.GetProperty("piattaforma").EnumerateArray())
        {
            var worker = Flag(p, "solo-nel-worker");
            var name = p.GetProperty("nome").GetString()!;
            if (worker ? windows : name.EndsWith("." + runtimeIdentifier, StringComparison.Ordinal))
                found.Add(Make(p, worker ? InWorker : Runtime));
        }
        return found.OrderBy(e => e.Nome, StringComparer.OrdinalIgnoreCase).ThenBy(e => e.Versione, StringComparer.Ordinal).ToList();
    }

    private static bool Flag(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.GetBoolean();

    private static Entry Make(JsonElement e, string? note) => new(
        e.GetProperty("nome").GetString()!, e.GetProperty("versione").GetString()!,
        e.GetProperty("licenza").GetString()!, e.GetProperty("copyright").GetString()!, note);
}
