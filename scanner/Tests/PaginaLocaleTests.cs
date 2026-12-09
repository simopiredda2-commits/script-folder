using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.Extensions.Hosting;
using Scanner.App;
using Scanner.Core;
using Xunit;

namespace Scanner.Tests;

public class PaginaLocaleTests
{
    [Fact]
    public async Task La_pagina_porta_il_codice_e_le_regole_di_sicurezza()
    {
        await using var p = await Running.StartAsync();
        var r = await p.Client.GetAsync("/");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        var html = await r.Content.ReadAsStringAsync();
        Assert.Contains($"<meta name=\"codice\" content=\"{Running.Code}\" />", html);
        Assert.Contains("<title>Programma per lo scanner</title>", html);
        Assert.Contains("default-src 'none'", r.Headers.GetValues("Content-Security-Policy").Single());
        Assert.Contains("frame-ancestors 'none'", r.Headers.GetValues("Content-Security-Policy").Single());
        Assert.Equal("DENY", r.Headers.GetValues("X-Frame-Options").Single());
        Assert.Equal("nosniff", r.Headers.GetValues("X-Content-Type-Options").Single());
        Assert.Equal("no-referrer", r.Headers.GetValues("Referrer-Policy").Single());
        Assert.False(r.Headers.Contains("Server"));
    }

    [Theory]
    [InlineData("esempio.it")]
    [InlineData("127.0.0.1:1")]
    [InlineData("127.0.0.2")]
    public async Task Un_altro_indirizzo_non_ha_risposta(string host)
    {
        await using var p = await Running.StartAsync();
        var request = p.Request(HttpMethod.Get, "/api/stato");
        request.Headers.Host = host.Contains(':') || host == "127.0.0.2" ? host : $"{host}:{p.Port}";
        if (host == "127.0.0.2") request.Headers.Host = $"127.0.0.2:{p.Port}";
        var r = await p.Client.SendAsync(request);
        Assert.Equal(HttpStatusCode.MisdirectedRequest, r.StatusCode);
        Assert.Equal("", await r.Content.ReadAsStringAsync());
    }

    [Fact]
    public async Task Con_localhost_risponde()
    {
        await using var p = await Running.StartAsync();
        var request = p.Request(HttpMethod.Get, "/api/stato");
        request.Headers.Host = $"localhost:{p.Port}";
        Assert.Equal(HttpStatusCode.OK, (await p.Client.SendAsync(request)).StatusCode);
    }

    [Fact]
    public async Task L_API_vuole_il_codice_della_pagina()
    {
        await using var p = await Running.StartAsync();
        Assert.Equal(HttpStatusCode.Forbidden, (await p.Send(HttpMethod.Get, "/api/stato", code: false)).StatusCode);
        var wrong = new HttpRequestMessage(HttpMethod.Get, "/api/scanner");
        wrong.Headers.Add(LocalServer.TokenHeader, "codice-sbagliato");
        Assert.Equal(HttpStatusCode.Forbidden, (await p.Client.SendAsync(wrong)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await p.Send(HttpMethod.Post, "/api/prova", "{}", code: false)).StatusCode);
        var stato = await (await p.Send(HttpMethod.Get, "/api/stato")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(stato.GetProperty("simulato").GetBoolean());
        Assert.Equal("0.1.0", stato.GetProperty("versione").GetString());
    }

    [Fact]
    public async Task L_identita_risponde_senza_codice()
    {
        await using var p = await Running.StartAsync();
        var id = await p.Client.GetFromJsonAsync<JsonElement>("/api/identita");
        Assert.Equal(LocalServer.Identity, id.GetProperty("programma").GetString());
        Assert.True(await Instance.IsOursAsync(p.Port));
    }

    [Fact]
    public async Task Elenco_e_caratteristiche_degli_scanner()
    {
        await using var p = await Running.StartAsync();
        var list = await (await p.Send(HttpMethod.Get, "/api/scanner")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(2, list.GetArrayLength());
        var caps = await (await p.Send(HttpMethod.Get, $"/api/scanner/{SimulatedBackend.FlatbedId}")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(["vetro"], caps.GetProperty("lati").EnumerateArray().Select(e => e.GetString()));
        Assert.Equal(300, caps.GetProperty("dpiPerDifetto").GetInt32());
        Assert.Equal(HttpStatusCode.NotFound, (await p.Send(HttpMethod.Get, "/api/scanner/sconosciuto")).StatusCode);
    }

    [Fact]
    public async Task La_prova_restituisce_il_PDF()
    {
        await using var p = await Running.StartAsync();
        var r = await p.Send(HttpMethod.Post, "/api/prova",
            $$"""{"scanner":"{{SimulatedBackend.FeederId}}","lato":"fronte-retro","colori":"grigi","dpi":150}""");
        Assert.Equal(HttpStatusCode.OK, r.StatusCode);
        Assert.Equal("application/pdf", r.Content.Headers.ContentType?.MediaType);
        Assert.Equal("6", r.Headers.GetValues("X-Pagine").Single());
        Assert.StartsWith("%PDF-", System.Text.Encoding.ASCII.GetString(await r.Content.ReadAsByteArrayAsync())[..5]);
    }

    [Theory]
    [InlineData("Origin", "https://esempio.it")]
    [InlineData("Origin", "http://127.0.0.1:1")]
    [InlineData("Sec-Fetch-Site", "cross-site")]
    [InlineData("Sec-Fetch-Site", "same-site")]
    public async Task Chi_scrive_deve_venire_dalla_pagina(string header, string value)
    {
        await using var p = await Running.StartAsync();
        var request = p.Request(HttpMethod.Post, "/api/avvio-automatico", """{"attivo":true}""");
        request.Headers.Add(header, value);
        Assert.Equal(HttpStatusCode.Forbidden, (await p.Client.SendAsync(request)).StatusCode);
        Assert.False(p.Autostart.Enabled);
    }

    [Fact]
    public async Task La_stessa_origine_puo_scrivere()
    {
        await using var p = await Running.StartAsync();
        var request = p.Request(HttpMethod.Post, "/api/avvio-automatico", """{"attivo":true}""");
        request.Headers.Add("Origin", $"http://127.0.0.1:{p.Port}");
        request.Headers.Add("Sec-Fetch-Site", "same-origin");
        Assert.Equal(HttpStatusCode.OK, (await p.Client.SendAsync(request)).StatusCode);
        Assert.True(p.Autostart.Enabled);
    }

    [Fact]
    public async Task Solo_JSON_per_scrivere()
    {
        await using var p = await Running.StartAsync();
        var request = p.Request(HttpMethod.Post, "/api/avvio-automatico");
        request.Content = new StringContent("attivo=true", System.Text.Encoding.UTF8, "application/x-www-form-urlencoded");
        Assert.Equal(HttpStatusCode.UnsupportedMediaType, (await p.Client.SendAsync(request)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await p.Send(HttpMethod.Post, "/api/avvio-automatico", "non è JSON")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await p.Send(HttpMethod.Post, "/api/avvio-automatico", """{"attivo":"sì"}""")).StatusCode);
        Assert.False(p.Autostart.Enabled);
    }

    [Theory]
    [InlineData("""{"scanner":"simulato-vetro","lato":"laterale","colori":"grigi"}""", HttpStatusCode.BadRequest, "scelta")]
    [InlineData("""{"scanner":"simulato-vetro","lato":"vetro","colori":"seppia"}""", HttpStatusCode.BadRequest, "scelta")]
    [InlineData("""{"scanner":"simulato-vetro","lato":"vetro","colori":"grigi","dpi":72}""", HttpStatusCode.BadRequest, "scelta")]
    [InlineData("""{"scanner":"simulato-vetro","lato":"alimentatore","colori":"grigi"}""", HttpStatusCode.BadRequest, "scelta")]
    [InlineData("""{"scanner":"sconosciuto","lato":"vetro","colori":"grigi"}""", HttpStatusCode.NotFound, "scanner")]
    public async Task Le_scelte_sbagliate_hanno_un_messaggio(string body, HttpStatusCode status, string code)
    {
        await using var p = await Running.StartAsync();
        var r = await p.Send(HttpMethod.Post, "/api/prova", body);
        Assert.Equal(status, r.StatusCode);
        var e = await r.Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal(code, e.GetProperty("codice").GetString());
        Assert.False(string.IsNullOrWhiteSpace(e.GetProperty("messaggio").GetString()));
    }

    [Fact]
    public async Task Gli_errori_dello_scanner_restano_tra_gli_errori_recenti()
    {
        await using var p = await Running.StartAsync(new SimulatedBackend(0));
        var r = await p.Send(HttpMethod.Post, "/api/prova", $$"""{"scanner":"{{SimulatedBackend.FeederId}}","lato":"alimentatore","colori":"colori"}""");
        Assert.Equal(HttpStatusCode.ServiceUnavailable, r.StatusCode);
        var stato = await (await p.Send(HttpMethod.Get, "/api/stato")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.Equal("Nell'alimentatore non ci sono fogli.", stato.GetProperty("errori")[0].GetProperty("messaggio").GetString());
    }

    [Fact]
    public async Task L_avvio_automatico_si_accende_e_si_spegne()
    {
        await using var p = await Running.StartAsync();
        var on = await (await p.Send(HttpMethod.Post, "/api/avvio-automatico", """{"attivo":true}""")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(on.GetProperty("attivo").GetBoolean());
        var stato = await (await p.Send(HttpMethod.Get, "/api/stato")).Content.ReadFromJsonAsync<JsonElement>();
        Assert.True(stato.GetProperty("avvioAutomatico").GetProperty("attivo").GetBoolean());
        await p.Send(HttpMethod.Post, "/api/avvio-automatico", """{"attivo":false}""");
        Assert.False(p.Autostart.Enabled);
    }

    [Fact]
    public async Task Chiudi_ferma_il_programma()
    {
        await using var p = await Running.StartAsync();
        var r = await p.Send(HttpMethod.Post, "/api/chiudi", "{}");
        Assert.Equal(HttpStatusCode.Accepted, r.StatusCode);
        var stopped = p.App.WaitForShutdownAsync();
        Assert.Same(stopped, await Task.WhenAny(stopped, Task.Delay(TimeSpan.FromSeconds(10))));
    }

    [Fact]
    public async Task I_file_della_pagina_e_niente_fuori()
    {
        await using var p = await Running.StartAsync();
        var js = await p.Client.GetAsync("/pagina/app.js");
        Assert.Equal(HttpStatusCode.OK, js.StatusCode);
        Assert.Equal("text/javascript", js.Content.Headers.ContentType?.MediaType);
        Assert.Equal(HttpStatusCode.NotFound, (await p.Client.GetAsync("/pagina/..%2Flicenze.json")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await p.Client.GetAsync("/marchio/..%2F..%2Fpagina%2Fapp.js")).StatusCode);
        var licenze = await (await p.Send(HttpMethod.Get, "/api/licenze")).Content.ReadFromJsonAsync<JsonElement>();
        var voci = licenze.GetProperty("voci").EnumerateArray().ToArray();
        Assert.Contains(voci, e => e.GetProperty("nome").GetString() == "NAPS2.Sdk" && e.GetProperty("licenza").GetString() == "LGPL-2.1-or-later");
        Assert.DoesNotContain(voci, e => e.GetProperty("nome").GetString() == "xunit");
    }

    [Fact]
    public async Task La_porta_occupata_si_riconosce()
    {
        await using var first = await Running.StartAsync();
        var scans = new ScanService(new SimulatedBackend());
        await using var link = Running.NewLink(scans, new PairingStore(first.Store.Dir));
        var second = LocalServer.Build(new ServerSettings(first.Port, scans, new FakeAutostart(), new Brand(null, null), link));
        var e = await Assert.ThrowsAnyAsync<Exception>(() => second.StartAsync());
        Assert.True(LocalServer.IsAddressInUse(e));
        await second.DisposeAsync();
        Assert.True(await Instance.IsOursAsync(first.Port));
    }

    [Fact]
    public async Task Un_altro_programma_sulla_porta_non_e_il_nostro()
    {
        using var other = new System.Net.Sockets.TcpListener(IPAddress.Loopback, 0);
        other.Start();
        var port = ((IPEndPoint)other.LocalEndpoint).Port;
        var answer = Task.Run(async () =>
        {
            using var client = await other.AcceptTcpClientAsync();
            var stream = client.GetStream();
            _ = await stream.ReadAtLeastAsync(new byte[1024], 16, throwOnEndOfStream: false);
            await stream.WriteAsync("HTTP/1.1 200 OK\r\nContent-Type: application/json\r\nContent-Length: 17\r\nConnection: close\r\n\r\n{\"programma\":\"x\"}"u8.ToArray());
        });
        Assert.False(await Instance.IsOursAsync(port));
        await answer;
        other.Stop();
        Assert.False(await Instance.IsOursAsync(port));
    }

    [Theory]
    [InlineData(new string[0], 53790, false, false, null)]
    [InlineData(new[] { "--avvio", "--simulatore" }, 53790, true, true, null)]
    [InlineData(new[] { "--porta", "60000" }, 60000, false, false, null)]
    [InlineData(new[] { "--porta", "80" }, 53790, false, false, "Parametro non riconosciuto: --porta")]
    [InlineData(new[] { "--porta" }, 53790, false, false, "Parametro non riconosciuto: --porta")]
    [InlineData(new[] { "--boh" }, 53790, false, false, "Parametro non riconosciuto: --boh")]
    public void I_parametri_della_riga_di_comando(string[] args, int port, bool background, bool simulator, string? error)
    {
        var o = Options.Parse(args);
        Assert.Equal(error, o.Error);
        if (error is not null) return;
        Assert.Equal(port, o.Port);
        Assert.Equal(background, o.Background);
        Assert.Equal(simulator, o.Simulator);
    }
}
