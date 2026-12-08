using System.Runtime.InteropServices;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Xml.Linq;
using Scanner.App;
using Xunit;

namespace Scanner.Tests;

/// <summary>
/// Il registro delle licenze (licenze.json) contro quello che entra davvero nel programma: i file di
/// blocco, il runtime .NET che si scarica per costruirlo, il contenuto di NAPS2.Worker.exe; e contro i
/// pacchetti scaricati: che la licenza, i titolari e il sito scritti siano quelli dei pacchetti.
/// La politica delle licenze ammesse la controlla la prova del registro in packages/brand.
/// </summary>
public class LicenzeTests
{
    private static readonly JsonElement Registry = JsonDocument.Parse(File.ReadAllText(Path.Combine(Repo.Dir, "licenze.json"))).RootElement;
    private static JsonElement[] List(string name) => Registry.GetProperty(name).EnumerateArray().ToArray();
    private static readonly JsonElement[] Packages = List("pacchetti");
    private static readonly JsonElement[] Projects = List("progetti");
    private static readonly JsonElement[] Platform = List("piattaforma");

    private static string Text(JsonElement e, string name) => e.TryGetProperty(name, out var v) ? v.GetString() ?? "" : "";
    private static bool Flag(JsonElement e, string name) => e.TryGetProperty(name, out var v) && v.GetBoolean();
    private static string Key(JsonElement e) => $"{Text(e, "nome")} {Text(e, "versione")}";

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
        : Path.Combine(Environment.GetEnvironmentVariable(OperatingSystem.IsWindows() ? "USERPROFILE" : "HOME")!, ".nuget", "packages");

    private static string PackageDir(string name, string version) => Path.Combine(PackagesDir(), name.ToLowerInvariant(), version);

    /// <summary>La cartella di .NET che fa girare le prove: è quella dell'SDK che costruisce il programma.</summary>
    private static string DotnetRoot() => Path.GetFullPath(Path.Combine(RuntimeEnvironment.GetRuntimeDirectory(), "..", "..", ".."));

    /// <summary>
    /// Il pacchetto dell'avvio (apphost) per il sistema di questo computer non si scarica: l'SDK lo porta con
    /// sé, nella cartella «packs», senza i dati del pacchetto. Qui se ne controlla la versione; il pacchetto
    /// (licenza, titolari, impronta) lo controllano le prove sugli altri sistemi, come quelle su Linux.
    /// </summary>
    private static bool FromSdk(string name, string version) =>
        name == $"Microsoft.NETCore.App.Host.{RuntimeInformation.RuntimeIdentifier}"
        && !Directory.Exists(PackageDir(name, version))
        && Directory.Exists(Path.Combine(DotnetRoot(), "packs", name, version));

    private static XElement Nuspec(string name, string version) =>
        XDocument.Load(Directory.GetFiles(PackageDir(name, version), "*.nuspec").Single()).Root!
            .Elements().First(x => x.Name.LocalName == "metadata");

    private static XElement? Meta(XElement metadata, string tag) => metadata.Elements().FirstOrDefault(x => x.Name.LocalName == tag);

    private static string Sha256(byte[] bytes) => Convert.ToHexStringLower(SHA256.HashData(bytes));

    /// <summary>Le voci del programma con «PackageDownload»: le librerie che stanno solo nel worker.</summary>
    private static string[] Downloads() =>
        XDocument.Load(Path.Combine(Repo.Dir, "App", "App.csproj")).Descendants("PackageDownload")
            .Select(x => $"{x.Attribute("Include")!.Value} {x.Attribute("Version")!.Value.Trim('[', ']')}"
                + (x.Attribute("SoloNelWorker")?.Value == "true" ? "" : " (senza SoloNelWorker)"))
            .Order(StringComparer.Ordinal).ToArray();

    [Fact]
    public void Il_registro_ha_tutti_i_pacchetti_e_solo_quelli()
    {
        var program = new Dictionary<string, string>(Locked("Core"));
        foreach (var p in Locked("App")) program[p.Key] = p.Value;
        var all = new Dictionary<string, string>(Locked("Tests"));
        foreach (var p in program) all[p.Key] = p.Value;
        var locked = Packages.Where(e => !Flag(e, "solo-nel-worker"));
        Assert.Equal(all.Select(p => $"{p.Key} {p.Value}").Order(StringComparer.Ordinal), locked.Select(Key).Order(StringComparer.Ordinal));
        foreach (var e in locked)
            Assert.True(Flag(e, "prove") != program.ContainsKey(Text(e, "nome")), $"{Text(e, "nome")}: «prove» sbagliato");
        Assert.True(program.Count > 20);
        // Le librerie che stanno solo nel worker si scaricano per controllarle: sono i «PackageDownload».
        Assert.Equal(Packages.Where(e => Flag(e, "solo-nel-worker")).Select(Key).Order(StringComparer.Ordinal), Downloads());
    }

    [Fact]
    public void Le_licenze_scritte_sono_quelle_dei_pacchetti()
    {
        foreach (var e in Packages.Concat(Platform.Where(p => Text(p, "verifica") != "come")))
        {
            var name = Text(e, "nome");
            var version = Text(e, "versione");
            if (FromSdk(name, version)) continue;
            var metadata = Nuspec(name, version);
            var license = Meta(metadata, "license");
            switch (Text(e, "verifica"))
            {
                case "espressione":
                    Assert.Equal("expression", license?.Attribute("type")?.Value);
                    Assert.Equal(Text(e, "licenza"), license!.Value.Trim());
                    break;
                case "file":
                    Assert.Equal("file", license?.Attribute("type")?.Value);
                    Assert.Equal(Text(e, "file"), license!.Value.Trim());
                    Assert.Equal(Text(e, "impronta"), Sha256(File.ReadAllBytes(Path.Combine(PackageDir(name, version), Text(e, "file")))));
                    break;
                case "fonte":
                    // Il pacchetto non dichiara la licenza: è letta sulla fonte, all'indirizzo scritto.
                    Assert.Null(license);
                    Assert.StartsWith("https://", Text(e, "fonte"));
                    Assert.Equal(64, Text(e, "impronta").Length);
                    Assert.Equal(Text(e, "dichiarazione"), Meta(metadata, "licenseUrl")?.Value.Trim() ?? "");
                    break;
                default:
                    Assert.Fail($"{name}: verifica sconosciuta");
                    break;
            }
            Assert.Equal(Text(e, "copyright"), (Meta(metadata, "copyright") ?? Meta(metadata, "authors"))!.Value.Trim());
            Assert.Equal(Text(e, "sito"), Meta(metadata, "projectUrl")?.Value.Trim() ?? "");
        }
    }

    [Fact]
    public void Il_runtime_incluso_è_quello_che_si_scarica_per_costruire_il_programma()
    {
        // Le versioni del runtime e dell'avvio che la costruzione scarica per ogni sistema, tranne Linux,
        // che serve solo per le prove.
        using var assets = JsonDocument.Parse(File.ReadAllText(Path.Combine(Repo.Dir, "App", "obj", "project.assets.json")));
        var downloaded = assets.RootElement.GetProperty("project").GetProperty("frameworks").GetProperty("net10.0")
            .GetProperty("downloadDependencies").EnumerateArray()
            .Select(d => $"{d.GetProperty("name").GetString()} {d.GetProperty("version").GetString()!.Trim('[', ']').Split(',')[0].Trim()}")
            .Where(d => !d.Contains(".linux-", StringComparison.Ordinal) && !Downloads().Contains(d))
            .Order(StringComparer.Ordinal).ToArray();
        var registered = Platform.Where(p => !Flag(p, "solo-nel-worker")).Select(Key).Order(StringComparer.Ordinal).ToArray();
        var fromSdk = Platform.Where(p => FromSdk(Text(p, "nome"), Text(p, "versione")) && !downloaded.Contains(Key(p))).Select(Key);
        Assert.Equal(downloaded.Concat(fromSdk).Order(StringComparer.Ordinal), registered);
        Assert.Equal(9, registered.Length);
        foreach (var p in Platform)
        {
            if (Text(p, "verifica") == "come")
            {
                // Come un'altra voce: lo stesso runtime, per un altro processore (quello del worker è della
                // versione con cui NAPS2 lo ha costruito).
                var same = Platform.Single(o => Text(o, "nome") == Text(p, "come"));
                foreach (var field in new[] { "licenza", "copyright", "sito" })
                    Assert.Equal(Text(same, field), Text(p, field));
                continue;
            }
            if (FromSdk(Text(p, "nome"), Text(p, "versione"))) continue;
            var dir = PackageDir(Text(p, "nome"), Text(p, "versione"));
            var sha512 = File.ReadAllText(Path.Combine(dir, $"{Text(p, "nome").ToLowerInvariant()}.{Text(p, "versione")}.nupkg.sha512")).Trim();
            Assert.Equal(sha512, Text(p, "sha512"));
        }
    }

    [Fact]
    public void Il_worker_di_NAPS2_contiene_quello_che_dice_il_registro()
    {
        var worker = Registry.GetProperty("worker");
        var package = Packages.Single(e => Text(e, "nome") == Text(worker, "pacchetto"));
        var dir = PackageDir(Text(package, "nome"), Text(package, "versione"));
        var exe = File.ReadAllBytes(Path.Combine(dir, "contentFiles", Text(worker, "file")));
        var libraries = Deps(exe).GetProperty("libraries").EnumerateObject()
            .Select(l => l.Name.Replace("runtimepack.", "", StringComparison.Ordinal).Replace('/', ' '))
            .Order(StringComparer.OrdinalIgnoreCase).ToArray();
        var content = worker.GetProperty("contenuto").EnumerateArray().Select(c => c.GetString()!).ToArray();
        Assert.Equal(libraries, content);
        // Ogni cosa nel worker ha la sua voce: un pacchetto, un progetto di NAPS2 o il runtime.
        var known = Packages.Concat(Projects).Concat(Platform).Select(Key).ToHashSet();
        Assert.DoesNotContain(content, c => !known.Contains(c));
        // Il codice di NAPS2 è quello della revisione scritta, e la licenza del progetto del worker è
        // quella del pacchetto, a parte gli a capo di Windows.
        var repository = Meta(Nuspec(Text(package, "nome"), Text(package, "versione")), "repository");
        Assert.Equal(Text(worker, "revisione"), repository?.Attribute("commit")?.Value);
        var packageLicense = File.ReadAllText(Path.Combine(dir, Text(package, "file"))).Replace("\r", "", StringComparison.Ordinal);
        foreach (var p in Projects)
        {
            Assert.Contains($"/{Text(worker, "revisione")}/", Text(p, "fonte"), StringComparison.Ordinal);
            Assert.Equal(Text(p, "impronta"), Sha256(Encoding.UTF8.GetBytes(packageLicense)));
            Assert.Equal(Text(package, "licenza"), Text(p, "licenza"));
        }
    }

    /// <summary>
    /// Il deps.json dentro un eseguibile in un file solo di .NET: nel pacchetto è un testo non compresso,
    /// che comincia con la graffa prima di «runtimeTarget».
    /// </summary>
    internal static JsonElement Deps(byte[] exe)
    {
        var marker = Encoding.UTF8.GetBytes("\"runtimeTarget\"");
        var at = exe.AsSpan().IndexOf(marker);
        Assert.True(at > 0, "Nel worker non c'è l'elenco delle librerie");
        var start = exe.AsSpan(0, at).LastIndexOf((byte)'{');
        var depth = 0;
        for (var i = start; i < exe.Length; i++)
        {
            if (exe[i] == (byte)'{') depth++;
            else if (exe[i] == (byte)'}' && --depth == 0)
                return JsonDocument.Parse(exe.AsMemory(start, i - start + 1)).RootElement.Clone();
        }
        throw new InvalidDataException("Elenco delle librerie del worker non chiuso");
    }

    [Fact]
    public void La_pagina_mostra_i_componenti_del_sistema_per_cui_il_programma_è_costruito()
    {
        string[] Names(IEnumerable<Licences.Entry> entries) => entries.Select(e => e.Nome).ToArray();
        var windows = Licences.For("win-x64", windows: true);
        var mac = Licences.For("osx-arm64", windows: false);
        foreach (var list in new[] { windows, mac })
        {
            Assert.Contains("NAPS2.Sdk", Names(list));
            Assert.DoesNotContain(list, e => Packages.Any(p => Flag(p, "prove") && Text(p, "nome") == e.Nome));
        }
        Assert.Contains("Microsoft.NETCore.App.Runtime.win-x64", Names(windows));
        Assert.Contains("Microsoft.NETCore.App.Runtime.win-x86", Names(windows));
        Assert.DoesNotContain("Microsoft.NETCore.App.Runtime.osx-arm64", Names(windows));
        Assert.Contains(windows, e => e.Nome == "NAPS2.Worker" && e.Nota == Licences.InWorker);
        Assert.Contains(windows, e => e.Nome == "System.Drawing.Common" && e.Nota == Licences.InWorker);
        Assert.Contains("Microsoft.AspNetCore.App.Runtime.osx-arm64", Names(mac));
        Assert.DoesNotContain(mac, e => e.Nota == Licences.InWorker || e.Nome.EndsWith(".win-x64", StringComparison.Ordinal));
        Assert.Equal(3, mac.Count(e => e.Nota == Licences.Runtime));
    }
}
