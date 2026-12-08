using System.Security.Cryptography;
using System.Text.Json;
using System.Xml.Linq;
using Xunit;

namespace Scanner.Tests;

/// <summary>
/// Il registro delle licenze (licenze.json) contro i file di blocco e contro i pacchetti scaricati:
/// che ci siano tutti, alla versione giusta, e che la licenza scritta sia quella dei pacchetti.
/// La politica delle licenze ammesse la controlla la prova delle provenienze del repository.
/// </summary>
public class LicenzeTests
{
    private static readonly JsonElement[] Entries = JsonDocument.Parse(File.ReadAllText(Path.Combine(Repo.Dir, "licenze.json")))
        .RootElement.GetProperty("pacchetti").EnumerateArray().ToArray();

    private static string Text(JsonElement e, string name) => e.TryGetProperty(name, out var v) ? v.GetString() ?? "" : "";

    /// <summary>I pacchetti di un file di blocco, in tutte le sezioni (anche per sistema).</summary>
    private static Dictionary<string, string> Locked(string project)
    {
        var doc = JsonDocument.Parse(File.ReadAllText(Path.Combine(Repo.Dir, project, "packages.lock.json")));
        var found = new Dictionary<string, string>();
        foreach (var section in doc.RootElement.GetProperty("dependencies").EnumerateObject())
            foreach (var p in section.Value.EnumerateObject())
                if (p.Value.GetProperty("type").GetString() != "Project")
                    found[p.Name] = p.Value.GetProperty("resolved").GetString()!;
        return found;
    }

    private static string PackagesDir() =>
        Environment.GetEnvironmentVariable("NUGET_PACKAGES") is { Length: > 0 } custom ? custom
        : Path.Combine(Environment.GetFolderPath(Environment.SpecialFolder.UserProfile), ".nuget", "packages");

    [Fact]
    public void Il_registro_ha_tutti_i_pacchetti_e_solo_quelli()
    {
        var program = new Dictionary<string, string>(Locked("Core"));
        foreach (var p in Locked("App")) program[p.Key] = p.Value;
        var all = new Dictionary<string, string>(Locked("Tests"));
        foreach (var p in program) all[p.Key] = p.Value;
        var registered = Entries.ToDictionary(e => Text(e, "nome"), e => Text(e, "versione"));
        Assert.Equal(all.OrderBy(p => p.Key, StringComparer.Ordinal), registered.OrderBy(p => p.Key, StringComparer.Ordinal));
        foreach (var e in Entries)
        {
            var onlyTests = e.TryGetProperty("prove", out var t) && t.GetBoolean();
            Assert.True(onlyTests != program.ContainsKey(Text(e, "nome")), $"{Text(e, "nome")}: «prove» sbagliato");
        }
        Assert.True(program.Count > 20);
    }

    [Fact]
    public void Le_licenze_scritte_sono_quelle_dei_pacchetti()
    {
        var dir = PackagesDir();
        foreach (var e in Entries)
        {
            var name = Text(e, "nome");
            var version = Text(e, "versione");
            var folder = Path.Combine(dir, name.ToLowerInvariant(), version);
            var nuspec = XDocument.Load(Directory.GetFiles(folder, "*.nuspec").Single());
            XElement? Meta(string tag) => nuspec.Root!.Elements().First(x => x.Name.LocalName == "metadata").Elements().FirstOrDefault(x => x.Name.LocalName == tag);
            var license = Meta("license");
            switch (Text(e, "verifica"))
            {
                case "espressione":
                    Assert.Equal("expression", license?.Attribute("type")?.Value);
                    Assert.Equal(Text(e, "licenza"), license!.Value.Trim());
                    break;
                case "file":
                    Assert.Equal("file", license?.Attribute("type")?.Value);
                    Assert.Equal(Text(e, "file"), license!.Value.Trim());
                    Assert.Equal(Text(e, "impronta"), Convert.ToHexStringLower(SHA256.HashData(File.ReadAllBytes(Path.Combine(folder, Text(e, "file"))))));
                    break;
                case "fonte":
                    // Il pacchetto non dichiara la licenza: è letta sulla fonte, all'indirizzo scritto.
                    Assert.Null(license);
                    Assert.StartsWith("https://", Text(e, "fonte"));
                    Assert.Equal(64, Text(e, "impronta").Length);
                    Assert.Equal(Text(e, "dichiarazione"), Meta("licenseUrl")?.Value.Trim() ?? "");
                    break;
                default:
                    Assert.Fail($"{name}: verifica sconosciuta");
                    break;
            }
            Assert.Equal(Text(e, "copyright"), (Meta("copyright") ?? Meta("authors"))!.Value.Trim());
            Assert.Equal(Text(e, "sito"), Meta("projectUrl")?.Value.Trim() ?? "");
        }
    }
}
