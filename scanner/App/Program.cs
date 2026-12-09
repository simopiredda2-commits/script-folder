using System.Diagnostics;
using System.Net.Http.Json;
using System.Text.Json;
using Scanner.App;
using Scanner.Core;

var options = Options.Parse(args);
if (options.Error is not null)
{
    Console.Error.WriteLine(options.Error);
    Console.Error.WriteLine(Options.Usage);
    return 2;
}
if (options.Help)
{
    Console.WriteLine(Options.Usage);
    return 0;
}

var brand = Brand.Load();
var url = $"http://127.0.0.1:{options.Port}/";
IScanBackend backend = options.Simulator ? new SimulatedBackend() : new Naps2Backend();
var autostart = Autostart.ForThisComputer(brand.DisplayName, Environment.ProcessPath ?? "");
var scans = new ScanService(backend);
string dataDir;
try
{
    dataDir = options.DataDir ?? PairingStore.DefaultDir(LocalServer.Identity);
}
catch (InvalidOperationException e)
{
    Console.Error.WriteLine(e.Message);
    return 4;
}
// Il collegamento con lo studio (D433): parte solo se il programma non era già aperto.
var link = new StudioLink(scans, new PairingStore(dataDir), new StudioLinkOptions
{
    AllowedHosts = Brand.AllowedServices,
    UserAgent = $"{LocalServer.Identity}/{Brand.Version}",
    Version = Brand.Version,
});
var app = LocalServer.Build(new ServerSettings(options.Port, scans, autostart, brand, link));
try
{
    await app.StartAsync();
}
catch (Exception e) when (LocalServer.IsAddressInUse(e))
{
    // Il programma è già aperto: si apre la sua pagina e basta.
    if (await Instance.IsOursAsync(options.Port))
    {
        if (!options.Background) Browser.Open(url);
        return 0;
    }
    Console.Error.WriteLine($"La porta {options.Port} è occupata da un altro programma.");
    return 3;
}
link.Start();
if (!options.Background && !options.NoBrowser) Browser.Open(url);
await app.WaitForShutdownAsync();
await link.DisposeAsync();
(backend as IDisposable)?.Dispose();
return 0;

/// <summary>I parametri della riga di comando.</summary>
internal sealed record Options(int Port, bool Background, bool Simulator, bool NoBrowser, bool Help, string? Error, string? DataDir = null)
{
    public const string Usage = """
        Parametri:
          --avvio          avvio con il computer: nessuna pagina aperta
          --simulatore     scanner simulato, per le prove
          --porta N        porta sul computer (per difetto 53790)
          --senza-browser  non apre la pagina
          --dati CARTELLA  cartella dell'abbinamento allo studio (per le prove)
          --aiuto          questo elenco
        """;

    public static Options Parse(string[] args)
    {
        var o = new Options(LocalServer.DefaultPort, false, false, false, false, null);
        for (var i = 0; i < args.Length; i++)
        {
            switch (args[i])
            {
                case Autostart.Flag: o = o with { Background = true }; break;
                case "--simulatore": o = o with { Simulator = true }; break;
                case "--senza-browser": o = o with { NoBrowser = true }; break;
                case "--aiuto": o = o with { Help = true }; break;
                case "--dati" when i + 1 < args.Length && args[i + 1].Length > 0:
                    o = o with { DataDir = Path.GetFullPath(args[i + 1]) };
                    i++;
                    break;
                case "--porta" when i + 1 < args.Length && int.TryParse(args[i + 1], out var p) && p is > 1023 and < 65536:
                    o = o with { Port = p };
                    i++;
                    break;
                default: return o with { Error = $"Parametro non riconosciuto: {args[i]}" };
            }
        }
        return o;
    }
}

/// <summary>Il programma già aperto, riconosciuto dalla sua risposta.</summary>
internal static class Instance
{
    public static async Task<bool> IsOursAsync(int port)
    {
        try
        {
            using var client = new HttpClient { Timeout = TimeSpan.FromSeconds(3) };
            var answer = await client.GetFromJsonAsync<JsonElement>($"http://127.0.0.1:{port}/api/identita");
            return answer.TryGetProperty("programma", out var p) && p.GetString() == LocalServer.Identity;
        }
        catch (Exception e) when (e is HttpRequestException or TaskCanceledException or JsonException or NotSupportedException)
        {
            return false;
        }
    }
}

/// <summary>Il browser di sistema, sulla pagina del programma.</summary>
internal static class Browser
{
    public static void Open(string url)
    {
        try
        {
            if (OperatingSystem.IsWindows()) Process.Start(new ProcessStartInfo(url) { UseShellExecute = true });
            else if (OperatingSystem.IsMacOS()) Process.Start("open", [url]);
            else Process.Start("xdg-open", [url]);
        }
        catch (Exception e) when (e is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            Console.Error.WriteLine($"Apra nel browser: {url}");
        }
    }
}
