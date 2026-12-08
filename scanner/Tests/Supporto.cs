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

/// <summary>Il programma acceso su una porta libera, con lo scanner simulato e un codice noto.</summary>
public sealed class Running : IAsyncDisposable
{
    public const string Code = "codice-di-prova";
    public WebApplication App { get; }
    public int Port { get; }
    public HttpClient Client { get; }
    public FakeAutostart Autostart { get; } = new();

    private Running(WebApplication app, int port, FakeAutostart autostart)
    {
        App = app;
        Port = port;
        Autostart = autostart;
        Client = new HttpClient { BaseAddress = new Uri($"http://127.0.0.1:{port}/") };
    }

    public static async Task<Running> StartAsync(IScanBackend? backend = null, int port = 0)
    {
        var autostart = new FakeAutostart();
        var app = LocalServer.Build(new ServerSettings(port, new ScanService(backend ?? new SimulatedBackend()), autostart, new Brand(null, null)), Code);
        await app.StartAsync();
        var bound = new Uri(app.Urls.Single()).Port;
        return new Running(app, bound, autostart);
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
        await App.StopAsync();
        await App.DisposeAsync();
    }
}
