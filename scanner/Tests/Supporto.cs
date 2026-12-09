using System.Net.Http.Headers;
using System.Text;
using Microsoft.AspNetCore.Builder;
using Scanner.App;
using Scanner.Core;

namespace Scanner.Tests;

/// <summary>La cartella del programma nel repository, trovata risalendo da quella delle prove.</summary>
public static class Repo
{
    public static readonly string Dir = Find();

    private static string Find()
    {
        for (var d = new DirectoryInfo(AppContext.BaseDirectory); d is not null; d = d.Parent)
            if (File.Exists(Path.Combine(d.FullName, "licenze.json")) && File.Exists(Path.Combine(d.FullName, "Directory.Build.props")))
                return d.FullName;
        throw new InvalidOperationException("Cartella del programma non trovata");
    }
}

/// <summary>Un avvio automatico finto, in memoria.</summary>
public sealed class FakeAutostart : IAutostart
{
    public bool Available { get; init; } = true;
    public bool Enabled { get; private set; }
    public void Set(bool enabled) => Enabled = enabled;
}

/// <summary>
/// Il programma acceso su una porta libera, con lo scanner simulato, un codice noto e la cartella
/// dell'abbinamento in una cartella temporanea.
/// </summary>
public sealed class Running : IAsyncDisposable
{
    public const string Code = "codice-di-prova";
    public WebApplication App { get; }
    public int Port { get; }
    public HttpClient Client { get; }
    public FakeAutostart Autostart { get; } = new();
    public StudioLink Link { get; }
    public PairingStore Store { get; }

    private Running(WebApplication app, int port, FakeAutostart autostart, StudioLink link, PairingStore store)
    {
        App = app;
        Port = port;
        Autostart = autostart;
        Link = link;
        Store = store;
        Client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/") };
    }

    /// <summary>Le impostazioni del collegamento, con i tempi delle prove.</summary>
    public static readonly StudioLinkOptions Fast = new()
    {
        WaitSeconds = 1,
        Backoff = _ => TimeSpan.FromMilliseconds(50),
        Computer = "PC-DI-PROVA",
        SystemName = "Sistema di prova",
        Version = "0.1.0",
    };

    public static StudioLink NewLink(ScanService scans, PairingStore store, StudioLinkOptions? options = null) =>
        new(scans, store, options ?? Fast);

    public static async Task<Running> StartAsync(IScanBackend? backend = null, int port = 0, StudioLinkOptions? link = null, string? dataDir = null)
    {
        var autostart = new FakeAutostart();
        var scans = new ScanService(backend ?? new SimulatedBackend());
        var store = new PairingStore(dataDir ?? Directory.CreateTempSubdirectory("scanner-prove-").FullName);
        var studio = NewLink(scans, store, link);
        var app = LocalServer.Build(new ServerSettings(port, scans, autostart, new Brand(null, null), studio), Code);
        await app.StartAsync();
        studio.Start();
        var bound = new Uri(app.Urls.Single()).Port;
        return new Running(app, bound, autostart, studio, store);
    }

    public HttpRequestMessage Request(HttpMethod method, string path, string? json = null, bool code = true)
    {
        var request = new HttpRequestMessage(method, path);
        if (code) request.Headers.Add(LocalServer.TokenHeader, Code);
        if (json is not null) request.Content = new StringContent(json, Encoding.UTF8, new MediaTypeHeaderValue("application/json"));
        return request;
    }

    public Task<HttpResponseMessage> Send(HttpMethod method, string path, string? json = null, bool code = true) =>
        Client.SendAsync(Request(method, path, json, code));

    public async ValueTask DisposeAsync()
    {
        Client.Dispose();
        await Link.DisposeAsync();
        await App.StopAsync();
        await App.DisposeAsync();
        if (Directory.Exists(Store.Dir)) Directory.Delete(Store.Dir, true);
    }
}
