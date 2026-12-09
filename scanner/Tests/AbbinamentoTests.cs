using System.Collections.Concurrent;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Threading.Channels;
using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Logging;
using Scanner.Core;
using Xunit;

namespace Scanner.Tests;

/// <summary>
/// Un servizio dello studio finto, sul computer stesso, con le rotte del programma come le ha il
/// servizio vero (apps/api, D433): registra le domande del programma e gli dà le richieste in coda.
/// </summary>
public sealed class FakeStudio : IAsyncDisposable
{
    public static readonly string GoodCode = "Codice_di_prova-" + new string('a', 27);
    public static readonly string Credential = "Credenziale-" + new string('b', 31);

    private readonly WebApplication _app;
    public int Port { get; private set; }
    public bool Used { get; set; }
    public volatile bool Revoked;
    public volatile int DocumentStatus = 201;
    public ConcurrentQueue<object> Pending { get; } = new();
    public Channel<JsonElement> Pairs { get; } = Channel.CreateUnbounded<JsonElement>();
    public Channel<JsonElement> Waits { get; } = Channel.CreateUnbounded<JsonElement>();
    public Channel<(string Id, JsonElement Body)> Documents { get; } = Channel.CreateUnbounded<(string, JsonElement)>();
    public Channel<(string Id, JsonElement Body)> Failures { get; } = Channel.CreateUnbounded<(string, JsonElement)>();
    public Channel<string> Unpairs { get; } = Channel.CreateUnbounded<string>();

    /// <summary>Il testo che l'amministratore copia da Strumenti.</summary>
    public string Text => $"http://127.0.0.1:{Port}{PairingText.Path}#{GoodCode}";

    private FakeStudio(WebApplication app) => _app = app;

    public static async Task<FakeStudio> StartAsync()
    {
        var builder = WebApplication.CreateSlimBuilder();
        builder.WebHost.ConfigureKestrel(k =>
        {
            k.Listen(IPAddress.Loopback, 0);
            k.Limits.MaxRequestBodySize = 64 * 1024 * 1024;
        });
        builder.Logging.SetMinimumLevel(LogLevel.Warning);
        var fake = new FakeStudio(builder.Build());
        fake.Map();
        await fake._app.StartAsync();
        fake.Port = new Uri(fake._app.Urls.Single()).Port;
        return fake;
    }

    /// <summary>Una richiesta di scansione come la dà il servizio.</summary>
    public static object Request(string scanner, string lato, string colori, int dpi = 150, int pages = 100, int megabytes = 20) => new
    {
        id = Guid.NewGuid().ToString(),
        scanner,
        nomeScanner = scanner == SimulatedBackend.FeederId ? "Scanner simulato con l'alimentatore" : "Scanner simulato con il vetro",
        lato,
        colori,
        dpi,
        pagineMassime = pages,
        megabyteMassimi = megabytes,
        scadenza = DateTimeOffset.UtcNow.AddMinutes(10),
    };

    // Le funzioni hanno anche il CancellationToken: con il solo HttpContext sarebbero gestori grezzi.
    private void Map()
    {
        var gone = Results.Json(new { errore = "Il codice di abbinamento non vale più: ne serve uno nuovo da Strumenti, sezione «Scanner»" }, statusCode: 410);
        _app.MapPost("/api/programma-scanner/abbinamento/verifica", async (HttpContext c, CancellationToken ct) =>
        {
            var body = await Body(c, ct);
            return body.GetProperty("codice").GetString() == GoodCode && !Used
                ? Results.Json(new { studio = "Studio di prova", nome = "PC dell'accettazione", scade = DateTimeOffset.UtcNow.AddMinutes(10) })
                : gone;
        });
        _app.MapPost("/api/programma-scanner/abbinamento", async (HttpContext c, CancellationToken ct) =>
        {
            var body = await Body(c, ct);
            if (body.GetProperty("codice").GetString() != GoodCode || Used) return gone;
            Used = true;
            await Pairs.Writer.WriteAsync(body, CancellationToken.None);
            return Results.Json(new { dispositivo = Guid.NewGuid(), nome = "PC dell'accettazione", studio = "Studio di prova", credenziale = Credential },
                statusCode: 201);
        });
        _app.MapPost("/api/programma-scanner/attesa", async (HttpContext c, CancellationToken ct) =>
        {
            if (!Authorized(c)) return NotPaired();
            var body = await Body(c, ct);
            await Waits.Writer.WriteAsync(body, CancellationToken.None);
            var seconds = body.TryGetProperty("secondi", out var s) ? s.GetInt32() : 25;
            var until = DateTime.UtcNow.AddSeconds(Math.Min(seconds, 1));
            while (true)
            {
                if (Pending.TryDequeue(out var r)) return Results.Json(new { richiesta = r });
                if (DateTime.UtcNow >= until || ct.IsCancellationRequested) return Results.Json(new { richiesta = (object?)null });
                await Task.Delay(20, CancellationToken.None);
            }
        });
        _app.MapPost("/api/programma-scanner/richieste/{id}/documento", async (string id, HttpContext c, CancellationToken ct) =>
        {
            if (!Authorized(c)) return NotPaired();
            await Documents.Writer.WriteAsync((id, await Body(c, ct)), CancellationToken.None);
            return DocumentStatus == 201
                ? Results.Json(new { pagine = 1 }, statusCode: 201)
                : Results.Json(new { errore = "La richiesta è stata annullata da chi l’aveva fatta" }, statusCode: DocumentStatus);
        });
        _app.MapPost("/api/programma-scanner/richieste/{id}/errore", async (string id, HttpContext c, CancellationToken ct) =>
        {
            if (!Authorized(c)) return NotPaired();
            await Failures.Writer.WriteAsync((id, await Body(c, ct)), CancellationToken.None);
            return Results.Json(new { registrato = true });
        });
        _app.MapPost("/api/programma-scanner/togli", async (HttpContext c, CancellationToken ct) =>
        {
            await Unpairs.Writer.WriteAsync(c.Request.Headers.Authorization.ToString(), CancellationToken.None);
            return Authorized(c) ? Results.Json(new { tolto = true }) : NotPaired();
        });
    }

    private bool Authorized(HttpContext c) => !Revoked && c.Request.Headers.Authorization.ToString() == "Bearer " + Credential;

    private static IResult NotPaired() =>
        Results.Json(new { errore = "Il programma non è abbinato allo studio, o l’abbinamento è stato tolto: va abbinato di nuovo" }, statusCode: 401);

    private static async Task<JsonElement> Body(HttpContext c, CancellationToken ct)
    {
        using var doc = await JsonDocument.ParseAsync(c.Request.Body, cancellationToken: ct);
        return doc.RootElement.Clone();
    }

    public async ValueTask DisposeAsync()
    {
        await _app.StopAsync();
        await _app.DisposeAsync();
    }
}

internal static class ChannelExtensions
{
    public static async Task<T> Next<T>(this Channel<T> channel, int seconds = 20)
    {
        using var timeout = new CancellationTokenSource(TimeSpan.FromSeconds(seconds));
        return await channel.Reader.ReadAsync(timeout.Token);
    }
}

/// <summary>L'abbinamento allo studio e l'attesa delle richieste dalla cartella (D433), con il servizio finto.</summary>
public class AbbinamentoTests
{
    private static readonly string[] Allowed = ["servizio.example"];

    private static string Testo(string text) => JsonSerializer.Serialize(new { testo = text });

    private static async Task<JsonElement> Json(HttpResponseMessage r) => await r.Content.ReadFromJsonAsync<JsonElement>();

    private static async Task<JsonElement> Stato(Running p) =>
        (await Json(await p.Send(HttpMethod.Get, "/api/stato"))).GetProperty("abbinamento");

    private static async Task<JsonElement[]> Errori(Running p) =>
        (await Json(await p.Send(HttpMethod.Get, "/api/stato"))).GetProperty("errori").EnumerateArray().ToArray();

    private static async Task Abbina(Running p, FakeStudio studio)
    {
        var r = await p.Send(HttpMethod.Post, "/api/abbinamento", Testo(studio.Text));
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        await studio.Pairs.Next();
    }

    private static async Task Eventually(Func<Task<bool>> condition, int seconds = 30)
    {
        var until = DateTime.UtcNow.AddSeconds(seconds);
        while (!await condition())
        {
            if (DateTime.UtcNow > until) Assert.Fail("La condizione non si è avverata in tempo.");
            await Task.Delay(50);
        }
    }

    [Fact]
    public async Task Si_abbina_con_il_testo_e_manda_il_PDF_della_richiesta()
    {
        await using var studio = await FakeStudio.StartAsync();
        await using var p = await Running.StartAsync();
        Assert.False((await Stato(p)).GetProperty("abbinato").GetBoolean());

        var check = await p.Send(HttpMethod.Post, "/api/abbinamento/verifica", Testo(studio.Text));
        Assert.Equal(HttpStatusCode.OK, check.StatusCode);
        var v = await Json(check);
        Assert.Equal("Studio di prova", v.GetProperty("studio").GetString());
        Assert.Equal("PC dell'accettazione", v.GetProperty("nome").GetString());
        Assert.Equal($"127.0.0.1:{studio.Port}", v.GetProperty("servizio").GetString());
        Assert.False(studio.Used);

        var paired = await p.Send(HttpMethod.Post, "/api/abbinamento", Testo(studio.Text));
        Assert.Equal(HttpStatusCode.OK, paired.StatusCode);
        var a = await Json(paired);
        Assert.True(a.GetProperty("abbinato").GetBoolean());
        Assert.Equal("Studio di prova", a.GetProperty("studio").GetString());
        Assert.DoesNotContain(FakeStudio.Credential, a.GetRawText());
        var pair = await studio.Pairs.Next();
        Assert.Equal("PC-DI-PROVA", pair.GetProperty("computer").GetString());
        Assert.Equal("Sistema di prova", pair.GetProperty("sistema").GetString());
        Assert.Equal("0.1.0", pair.GetProperty("versione").GetString());

        // La credenziale resta nel file, che sul Mac e su Linux legge solo l'utente; non va alla pagina.
        Assert.Contains(FakeStudio.Credential, await File.ReadAllTextAsync(p.Store.FilePath));
        if (!OperatingSystem.IsWindows())
            Assert.Equal(UnixFileMode.UserRead | UnixFileMode.UserWrite, File.GetUnixFileMode(p.Store.FilePath));
        Assert.DoesNotContain(FakeStudio.Credential, await (await p.Send(HttpMethod.Get, "/api/stato")).Content.ReadAsStringAsync());

        // La prima domanda torna subito e porta gli scanner, con le scelte che offrono.
        var first = await studio.Waits.Next();
        Assert.Equal(0, first.GetProperty("secondi").GetInt32());
        var list = first.GetProperty("scanner").EnumerateArray().ToArray();
        var feeder = list.Single(x => x.GetProperty("id").GetString() == SimulatedBackend.FeederId);
        Assert.Equal(new[] { "vetro", "alimentatore", "fronte-retro" }, feeder.GetProperty("lati").EnumerateArray().Select(x => x.GetString()).ToArray());
        Assert.Equal(new[] { "colori", "grigi", "bianco-e-nero" }, feeder.GetProperty("colori").EnumerateArray().Select(x => x.GetString()).ToArray());
        Assert.Equal(new[] { 150, 200, 300, 600 }, feeder.GetProperty("dpi").EnumerateArray().Select(x => x.GetInt32()).ToArray());
        Assert.True(feeder.GetProperty("note").GetBoolean());
        Assert.Equal("simulato", feeder.GetProperty("driver").GetString());
        var flatbed = list.Single(x => x.GetProperty("id").GetString() == SimulatedBackend.FlatbedId);
        Assert.Equal(new[] { "vetro" }, flatbed.GetProperty("lati").EnumerateArray().Select(x => x.GetString()).ToArray());
        await Eventually(async () => (await Stato(p)).GetProperty("collegato").GetBoolean());
        // Le domande dopo restano aperte e non ripetono l'elenco.
        var second = await studio.Waits.Next();
        Assert.Equal(1, second.GetProperty("secondi").GetInt32());
        Assert.False(second.TryGetProperty("scanner", out _));

        studio.Pending.Enqueue(FakeStudio.Request(SimulatedBackend.FeederId, "fronte-retro", "grigi"));
        var (_, doc) = await studio.Documents.Next(60);
        var pdf = Convert.FromBase64String(doc.GetProperty("contenuto").GetString()!);
        Assert.Equal("%PDF-", Encoding.ASCII.GetString(pdf, 0, 5));
        await Eventually(async () => (await Stato(p)).GetProperty("ultima").ValueKind == JsonValueKind.Object);
        var last = (await Stato(p)).GetProperty("ultima");
        Assert.True(last.GetProperty("riuscita").GetBoolean());
        Assert.Equal("6 pagine mandate alla cartella.", last.GetProperty("esito").GetString());
        Assert.Equal("Scanner simulato con l'alimentatore", last.GetProperty("scanner").GetString());
    }

    [Fact]
    public async Task Le_scansioni_non_riuscite_tornano_alla_cartella_con_il_perche()
    {
        await using var studio = await FakeStudio.StartAsync();
        await using var p = await Running.StartAsync();
        await Abbina(p, studio);

        studio.Pending.Enqueue(FakeStudio.Request(SimulatedBackend.FlatbedId, "alimentatore", "colori"));
        var (_, side) = await studio.Failures.Next(30);
        Assert.Equal("scelta", side.GetProperty("codice").GetString());
        Assert.Equal("Questo scanner non ha l'alimentatore.", side.GetProperty("messaggio").GetString());

        studio.Pending.Enqueue(FakeStudio.Request(SimulatedBackend.FeederId, "fronte-retro", "bianco-e-nero", pages: 2));
        var (_, pages) = await studio.Failures.Next(60);
        Assert.Equal("troppe-pagine", pages.GetProperty("codice").GetString());
        Assert.Contains("al più 2", pages.GetProperty("messaggio").GetString());

        studio.Pending.Enqueue(FakeStudio.Request(SimulatedBackend.FeederId, "laterale", "colori"));
        var (_, odd) = await studio.Failures.Next(30);
        Assert.Equal("scelta", odd.GetProperty("codice").GetString());

        studio.Pending.Enqueue(FakeStudio.Request("scanner-che-non-c-e", "vetro", "colori"));
        var (_, missing) = await studio.Failures.Next(30);
        Assert.Equal("scanner", missing.GetProperty("codice").GetString());

        Assert.False(studio.Documents.Reader.TryRead(out _));
        Assert.Contains(await Errori(p), e => e.GetProperty("messaggio").GetString()!.Contains("non ha l'alimentatore"));
        var last = (await Stato(p)).GetProperty("ultima");
        Assert.False(last.GetProperty("riuscita").GetBoolean());
    }

    [Fact]
    public async Task La_richiesta_annullata_non_ferma_il_collegamento()
    {
        await using var studio = await FakeStudio.StartAsync();
        await using var p = await Running.StartAsync();
        await Abbina(p, studio);
        studio.DocumentStatus = 410;
        studio.Pending.Enqueue(FakeStudio.Request(SimulatedBackend.FlatbedId, "vetro", "colori"));
        await studio.Documents.Next(60);
        await Eventually(async () => (await Stato(p)).GetProperty("ultima").ValueKind == JsonValueKind.Object);
        var last = (await Stato(p)).GetProperty("ultima");
        Assert.False(last.GetProperty("riuscita").GetBoolean());
        Assert.Contains("annullata da chi l’aveva fatta", last.GetProperty("esito").GetString());
        Assert.Contains(await Errori(p), e => e.GetProperty("messaggio").GetString()!.Contains("annullata"));
        // Il programma continua ad aspettare.
        while (studio.Waits.Reader.TryRead(out _)) { }
        await studio.Waits.Next();
        Assert.True((await Stato(p)).GetProperty("collegato").GetBoolean());
    }

    [Fact]
    public async Task L_elenco_aggiornato_nella_pagina_va_subito_al_servizio()
    {
        await using var studio = await FakeStudio.StartAsync();
        await using var p = await Running.StartAsync();
        await Abbina(p, studio);
        Assert.True((await studio.Waits.Next()).TryGetProperty("scanner", out _));
        Assert.False((await studio.Waits.Next()).TryGetProperty("scanner", out _));
        Assert.Equal(HttpStatusCode.OK, (await p.Send(HttpMethod.Get, "/api/scanner")).StatusCode);
        for (var i = 0; i < 5; i++)
            if ((await studio.Waits.Next()).TryGetProperty("scanner", out _)) return;
        Assert.Fail("L'elenco aggiornato non è arrivato al servizio.");
    }

    [Fact]
    public async Task L_abbinamento_tolto_dallo_studio_si_cancella_anche_dal_PC()
    {
        await using var studio = await FakeStudio.StartAsync();
        await using var p = await Running.StartAsync();
        await Abbina(p, studio);
        await studio.Waits.Next();
        studio.Revoked = true;
        await Eventually(async () => !(await Stato(p)).GetProperty("abbinato").GetBoolean());
        Assert.False(File.Exists(p.Store.FilePath));
        Assert.Contains("tolto dallo studio", (await Stato(p)).GetProperty("problema").GetString());
        Assert.Contains(await Errori(p), e => e.GetProperty("messaggio").GetString()!.Contains("tolto dallo studio"));
    }

    [Fact]
    public async Task Togli_l_abbinamento_dalla_pagina()
    {
        await using var studio = await FakeStudio.StartAsync();
        await using var p = await Running.StartAsync();
        await Abbina(p, studio);
        var r = await Json(await p.Send(HttpMethod.Post, "/api/abbinamento/togli", "{}"));
        Assert.True(r.GetProperty("informato").GetBoolean());
        Assert.False(r.GetProperty("abbinamento").GetProperty("abbinato").GetBoolean());
        Assert.Equal("Bearer " + FakeStudio.Credential, await studio.Unpairs.Next());
        Assert.False(File.Exists(p.Store.FilePath));
        var again = await p.Send(HttpMethod.Post, "/api/abbinamento/togli", "{}");
        Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode);
    }

    [Fact]
    public async Task Senza_il_servizio_si_riprova_e_l_abbinamento_si_toglie_dal_PC()
    {
        var studio = await FakeStudio.StartAsync();
        await using var p = await Running.StartAsync();
        await Abbina(p, studio);
        await Eventually(async () => (await Stato(p)).GetProperty("collegato").GetBoolean());
        await studio.DisposeAsync();
        await Eventually(async () => !(await Stato(p)).GetProperty("collegato").GetBoolean());
        var a = await Stato(p);
        Assert.True(a.GetProperty("abbinato").GetBoolean());
        Assert.Contains("non si raggiunge", a.GetProperty("problema").GetString());
        var r = await Json(await p.Send(HttpMethod.Post, "/api/abbinamento/togli", "{}"));
        Assert.False(r.GetProperty("informato").GetBoolean());
        Assert.False(File.Exists(p.Store.FilePath));
    }

    [Fact]
    public async Task Il_codice_sbagliato_si_vede_prima_di_abbinare()
    {
        await using var studio = await FakeStudio.StartAsync();
        await using var p = await Running.StartAsync();
        var wrong = await p.Send(HttpMethod.Post, "/api/abbinamento/verifica", Testo(studio.Text.Replace(FakeStudio.GoodCode, new string('z', 43))));
        Assert.Equal(HttpStatusCode.BadRequest, wrong.StatusCode);
        Assert.Contains("non vale più", (await Json(wrong)).GetProperty("messaggio").GetString());
        var notText = await p.Send(HttpMethod.Post, "/api/abbinamento/verifica", Testo("ciao"));
        Assert.Equal(HttpStatusCode.BadRequest, notText.StatusCode);
        Assert.Contains("non è quello dell'abbinamento", (await Json(notText)).GetProperty("messaggio").GetString());
        Assert.Equal(HttpStatusCode.Forbidden, (await p.Send(HttpMethod.Post, "/api/abbinamento/verifica", Testo(studio.Text), code: false)).StatusCode);
        // Gli sbagli nel testo non sono errori del programma.
        Assert.Empty(await Errori(p));
        await Abbina(p, studio);
        var again = await p.Send(HttpMethod.Post, "/api/abbinamento", Testo(studio.Text));
        Assert.Equal(HttpStatusCode.BadRequest, again.StatusCode);
        Assert.Contains("già abbinato", (await Json(again)).GetProperty("messaggio").GetString());
    }

    [Fact]
    public async Task Un_abbinamento_salvato_che_non_vale_non_si_usa()
    {
        var dir = Directory.CreateTempSubdirectory("scanner-prove-").FullName;
        new PairingStore(dir).Save(new Pairing("https://altro.example/", "d", "PC", "Studio", FakeStudio.Credential, DateTimeOffset.Now));
        await using (var p = await Running.StartAsync(dataDir: dir))
        {
            var a = await Stato(p);
            Assert.False(a.GetProperty("abbinato").GetBoolean());
            Assert.Contains("non si abbina", a.GetProperty("problema").GetString());
        }
        dir = Directory.CreateTempSubdirectory("scanner-prove-").FullName;
        await File.WriteAllTextAsync(Path.Combine(dir, "abbinamento.json"), "{");
        await using (var p = await Running.StartAsync(dataDir: dir))
            Assert.Contains("non si legge", (await Stato(p)).GetProperty("problema").GetString());
    }

    [Theory]
    [InlineData("https://servizio.example/abbina-scanner#CODICE", "https://servizio.example/")]
    [InlineData("  HTTPS://Servizio.Example:8443/abbina-scanner#CODICE \n", "https://servizio.example:8443/")]
    [InlineData("http://127.0.0.1:3001/abbina-scanner#CODICE", "http://127.0.0.1:3001/")]
    [InlineData("http://localhost:5173/abbina-scanner#CODICE", "http://localhost:5173/")]
    public void Il_testo_dell_abbinamento_si_legge(string text, string service)
    {
        var (s, code) = PairingText.Parse(text.Replace("CODICE", FakeStudio.GoodCode), Allowed);
        Assert.Equal(service, s.ToString());
        Assert.Equal(FakeStudio.GoodCode, code);
    }

    [Theory]
    [InlineData("ciao", "non è quello")]
    [InlineData("https://servizio.example/abbina-scanner#corto", "non è quello")]
    [InlineData("https://servizio.example/abbina-scanner/#CODICE", "non è quello")]
    [InlineData("https://servizio.example/altro#CODICE", "non è quello")]
    [InlineData("https://chi:parola@servizio.example/abbina-scanner#CODICE", "non è quello")]
    [InlineData("https://servizio.example/abbina-scanner?x=1#CODICE", "non è quello")]
    [InlineData("file:///abbina-scanner#CODICE", "non è quello")]
    [InlineData("/abbina-scanner#CODICE", "non è quello")]
    [InlineData("http://servizio.example/abbina-scanner#CODICE", "https")]
    [InlineData("https://altro.example/abbina-scanner#CODICE", "non si abbina")]
    [InlineData("https://servizio.example.altro.test/abbina-scanner#CODICE", "non si abbina")]
    public void I_testi_che_non_vanno_si_rifiutano(string text, string why)
    {
        var e = Assert.Throws<ScanError>(() => PairingText.Parse(text.Replace("CODICE", FakeStudio.GoodCode), Allowed));
        Assert.Equal("scelta", e.Code);
        Assert.Contains(why, e.Message);
    }

    [Fact]
    public void Senza_servizi_scritti_nella_costruzione_solo_il_computer_stesso()
    {
        Assert.Throws<ScanError>(() => PairingText.Parse($"https://servizio.example/abbina-scanner#{FakeStudio.GoodCode}", []));
        Assert.Equal(43, FakeStudio.GoodCode.Length);
        Assert.Equal(43, FakeStudio.Credential.Length);
    }

    private static Func<string, string?> Env(params string[] vars)
    {
        var map = vars.Select(v => v.Split('=', 2)).ToDictionary(p => p[0], p => p[1]);
        return name => map.GetValueOrDefault(name);
    }

    [Fact]
    public void La_cartella_dei_dati_su_Windows()
    {
        Assert.Equal(@"C:\Utenti\prova\AppData\Local",
            PairingStore.UserDataDir(Env(@"LOCALAPPDATA=C:\Utenti\prova\AppData\Local", @"USERPROFILE=C:\Utenti\altro"), windows: true, mac: false));
        Assert.Equal(Path.Combine(@"C:\Utenti\prova", "AppData", "Local"),
            PairingStore.UserDataDir(Env(@"USERPROFILE=C:\Utenti\prova", "HOME=/home/prova"), windows: true, mac: false));
        var e = Assert.Throws<InvalidOperationException>(() => PairingStore.UserDataDir(Env("HOME=/home/prova"), windows: true, mac: false));
        Assert.Contains("--dati", e.Message);
    }

    [Fact]
    public void La_cartella_dei_dati_sul_Mac()
    {
        Assert.Equal(Path.Combine("/Users/prova", "Library", "Application Support"),
            PairingStore.UserDataDir(Env("HOME=/Users/prova", "XDG_DATA_HOME=/srv/dati"), windows: false, mac: true));
        Assert.Throws<InvalidOperationException>(() => PairingStore.UserDataDir(Env("XDG_DATA_HOME=/srv/dati"), windows: false, mac: true));
    }

    [Theory]
    [InlineData("/srv/dati", true)]
    [InlineData("relativo/dati", false)]
    [InlineData("", false)]
    [InlineData(null, false)]
    public void La_cartella_dei_dati_su_Linux(string? xdg, bool fromXdg)
    {
        var env = xdg is null ? Env("HOME=/home/prova") : Env("HOME=/home/prova", $"XDG_DATA_HOME={xdg}");
        Assert.Equal(fromXdg ? xdg : Path.Combine("/home/prova", ".local", "share"), PairingStore.UserDataDir(env, windows: false, mac: false));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("relativo")]
    public void Senza_la_cartella_dell_utente_si_chiede_dove_salvare(string? home)
    {
        var env = home is null ? Env() : Env($"HOME={home}");
        var e = Assert.Throws<InvalidOperationException>(() => PairingStore.UserDataDir(env, windows: false, mac: false));
        Assert.Contains("--dati", e.Message);
    }
}
