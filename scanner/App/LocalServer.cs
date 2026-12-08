using System.Net;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Connections;
using Scanner.Core;

namespace Scanner.App;

/// <summary>Che cosa serve alla pagina locale.</summary>
public sealed record ServerSettings(int Port, ScanService Scans, IAutostart Autostart, Brand Brand);

/// <summary>Gli ultimi errori, solo in memoria: la pagina li mostra per chi deve capire che cosa non va.</summary>
public sealed class RecentErrors
{
    private readonly Queue<(DateTimeOffset When, string Message)> _items = new();
    private readonly Lock _lock = new();

    public void Add(string message)
    {
        lock (_lock)
        {
            _items.Enqueue((DateTimeOffset.Now, message));
            while (_items.Count > 20) _items.Dequeue();
        }
    }

    public IReadOnlyList<(DateTimeOffset When, string Message)> List()
    {
        lock (_lock) return _items.Reverse().ToList();
    }
}

/// <summary>
/// Il servizio del programma, solo sul computer stesso (127.0.0.1). Risponde soltanto alla sua
/// pagina: l'indirizzo dev'essere il suo (contro chi cambia il nome a dominio), le richieste
/// dell'API portano il codice scritto nella pagina, e chi scrive deve venire dalla stessa origine.
/// </summary>
public static class LocalServer
{
    public const int DefaultPort = 53790;
    public const string TokenHeader = "X-Token";
    public const string Identity = "programma-per-lo-scanner";

    private static readonly Dictionary<string, Source> Sides = new()
    {
        ["vetro"] = Source.Flatbed,
        ["alimentatore"] = Source.Feeder,
        ["fronte-retro"] = Source.Duplex,
    };

    private static readonly Dictionary<string, ColorMode> Colors = new()
    {
        ["colori"] = ColorMode.Color,
        ["grigi"] = ColorMode.Gray,
        ["bianco-e-nero"] = ColorMode.BlackWhite,
    };

    public static string SideName(Source s) => Sides.First(p => p.Value == s).Key;
    public static string ColorName(ColorMode c) => Colors.First(p => p.Value == c).Key;

    public static bool IsAddressInUse(Exception e) =>
        e is AddressInUseException || (e.InnerException is { } inner && IsAddressInUse(inner));

    public static WebApplication Build(ServerSettings settings, string? token = null)
    {
        var builder = WebApplication.CreateSlimBuilder(new WebApplicationOptions
        {
            ApplicationName = typeof(LocalServer).Assembly.GetName().Name,
            ContentRootPath = AppContext.BaseDirectory,
        });
        builder.WebHost.ConfigureKestrel(k =>
        {
            k.Listen(IPAddress.Loopback, settings.Port);
            k.AddServerHeader = false;
            k.Limits.MaxRequestBodySize = 16 * 1024;
        });
        builder.Logging.SetMinimumLevel(LogLevel.Warning);
        var app = builder.Build();
        var secret = token ?? Convert.ToBase64String(RandomNumberGenerator.GetBytes(32)).TrimEnd('=').Replace('+', '-').Replace('/', '_');
        var errors = new RecentErrors();
        app.Use((context, next) => Guard(context, next, secret));

        app.MapGet("/", () => Results.Text(Page(secret, settings.Brand), "text/html; charset=utf-8"));
        app.MapGet("/pagina/{file}", (string file) => Embedded("pagina/" + file));
        app.MapGet("/marchio/{**file}", (string file) => Embedded("marchio/" + file));
        app.MapGet("/api/identita", () => Results.Json(new { programma = Identity, versione = Brand.Version }));
        app.MapGet("/api/stato", () => Results.Json(new
        {
            versione = Brand.Version,
            titolo = Brand.Title,
            prodotto = settings.Brand.Product,
            azienda = settings.Brand.Company,
            simulato = settings.Scans.Kind == "simulato",
            avvioAutomatico = new { disponibile = settings.Autostart.Available, attivo = settings.Autostart.Enabled },
            errori = errors.List().Select(e => new { quando = e.When.ToString("dd/MM/yyyy HH:mm:ss"), messaggio = e.Message }),
        }));
        app.MapGet("/api/scanner", async (HttpContext context, CancellationToken aborted) =>
            await Answer(errors, async () =>
            {
                var list = await settings.Scans.ListAsync(aborted);
                return Results.Json(list.Select(d => new { id = d.Id, nome = d.Name, driver = d.Driver }));
            }));
        app.MapGet("/api/scanner/{id}", async (string id, CancellationToken aborted) =>
            await Answer(errors, async () =>
            {
                var caps = await settings.Scans.CapsAsync(id, aborted);
                return Results.Json(new
                {
                    lati = caps.Sources.Select(SideName),
                    colori = caps.Colors.Select(ColorName),
                    dpi = caps.Dpi,
                    note = caps.Known,
                    dpiPerDifetto = caps.Dpi.Contains(Choices.DefaultDpi) ? Choices.DefaultDpi : caps.Dpi[0],
                });
            }));
        app.MapPost("/api/prova", async (HttpContext context, CancellationToken aborted) =>
            await Answer(errors, async () =>
            {
                var request = await Read(context);
                var result = await settings.Scans.ScanAsync(request, aborted);
                context.Response.Headers["X-Pagine"] = result.Pages.ToString();
                return Results.File(result.Pdf, "application/pdf", "prova-di-scansione.pdf");
            }));
        app.MapPost("/api/avvio-automatico", async (HttpContext context, CancellationToken aborted) =>
            await Answer(errors, async () =>
            {
                using var body = await JsonDocument.ParseAsync(context.Request.Body, cancellationToken: aborted);
                if (!body.RootElement.TryGetProperty("attivo", out var value) || value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                    throw new ScanError("scelta", "Manca la scelta dell'avvio automatico.");
                if (!settings.Autostart.Available)
                    throw new ScanError("avvio", "L'avvio automatico non c'è su questo sistema.");
                try
                {
                    settings.Autostart.Set(value.GetBoolean());
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException or System.Security.SecurityException)
                {
                    throw new ScanError("avvio", "L'avvio automatico non è stato cambiato: " + e.Message, e);
                }
                return Results.Json(new { attivo = settings.Autostart.Enabled });
            }));
        // Una funzione con il solo HttpContext sarebbe presa per un gestore grezzo: la risposta
        // restituita non partirebbe. Per questo le funzioni qui hanno anche il CancellationToken.
        app.MapPost("/api/chiudi", (HttpContext context, CancellationToken aborted) =>
        {
            context.Response.OnCompleted(() =>
            {
                app.Lifetime.StopApplication();
                return Task.CompletedTask;
            });
            return Results.Json(new { chiuso = true }, statusCode: StatusCodes.Status202Accepted);
        });
        app.MapGet("/api/licenze", () => Results.Json(new { voci = Licences.ForThisComputer() }));
        return app;
    }

    /// <summary>I controlli di ogni richiesta, prima delle risposte.</summary>
    private static async Task Guard(HttpContext context, Func<Task> next, string secret)
    {
        var host = context.Request.Host;
        if (host.Host is not ("127.0.0.1" or "localhost") || host.Port != context.Connection.LocalPort)
        {
            context.Response.StatusCode = StatusCodes.Status421MisdirectedRequest;
            return;
        }
        var headers = context.Response.Headers;
        headers.ContentSecurityPolicy = "default-src 'none'; script-src 'self'; style-src 'self'; font-src 'self'; img-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'none'";
        headers.XContentTypeOptions = "nosniff";
        headers["Referrer-Policy"] = "no-referrer";
        headers["Cross-Origin-Resource-Policy"] = "same-origin";
        headers["Cross-Origin-Opener-Policy"] = "same-origin";
        headers.XFrameOptions = "DENY";
        headers.CacheControl = "no-store";
        var path = context.Request.Path.Value ?? "";
        if (path.StartsWith("/api/", StringComparison.Ordinal) && path != "/api/identita")
        {
            var given = Encoding.UTF8.GetBytes(context.Request.Headers[TokenHeader].ToString());
            if (!CryptographicOperations.FixedTimeEquals(given, Encoding.UTF8.GetBytes(secret)))
            {
                await Refuse(context, StatusCodes.Status403Forbidden, "Richiesta senza il codice della pagina del programma.");
                return;
            }
        }
        if (HttpMethods.IsPost(context.Request.Method))
        {
            var origin = context.Request.Headers.Origin.ToString();
            var site = context.Request.Headers["Sec-Fetch-Site"].ToString();
            if ((origin.Length > 0 && origin != $"http://{host}") || (site.Length > 0 && site is not ("same-origin" or "none")))
            {
                await Refuse(context, StatusCodes.Status403Forbidden, "Richiesta da un'altra pagina.");
                return;
            }
            if (context.Request.ContentType?.Split(';')[0].Trim() != "application/json")
            {
                await Refuse(context, StatusCodes.Status415UnsupportedMediaType, "La richiesta dev'essere in JSON.");
                return;
            }
        }
        await next();
    }

    private static Task Refuse(HttpContext context, int status, string message)
    {
        context.Response.StatusCode = status;
        return context.Response.WriteAsJsonAsync(new { codice = "rifiutata", messaggio = message });
    }

    /// <summary>La risposta, o l'errore in italiano con il suo codice.</summary>
    private static async Task<IResult> Answer(RecentErrors errors, Func<Task<IResult>> work)
    {
        try
        {
            return await work();
        }
        catch (ScanError e)
        {
            if (e.Code != "scelta") errors.Add(e.Message);
            var status = e.Code switch
            {
                "scelta" => StatusCodes.Status400BadRequest,
                "scanner" => StatusCodes.Status404NotFound,
                "occupato" => StatusCodes.Status409Conflict,
                _ => StatusCodes.Status503ServiceUnavailable,
            };
            return Results.Json(new { codice = e.Code, messaggio = e.Message }, statusCode: status);
        }
        catch (JsonException)
        {
            return Results.Json(new { codice = "scelta", messaggio = "La richiesta non è un JSON valido." }, statusCode: StatusCodes.Status400BadRequest);
        }
    }

    private static async Task<ScanSettings> Read(HttpContext context)
    {
        using var body = await JsonDocument.ParseAsync(context.Request.Body, cancellationToken: context.RequestAborted);
        var root = body.RootElement;
        string Text(string name) => root.TryGetProperty(name, out var v) && v.ValueKind == JsonValueKind.String ? v.GetString()! : "";
        if (!Sides.TryGetValue(Text("lato"), out var side))
            throw new ScanError("scelta", "Il lato dev'essere «vetro», «alimentatore» o «fronte-retro».");
        if (!Colors.TryGetValue(Text("colori"), out var color))
            throw new ScanError("scelta", "I colori devono essere «colori», «grigi» o «bianco-e-nero».");
        var dpi = root.TryGetProperty("dpi", out var d) && d.ValueKind == JsonValueKind.Number && d.TryGetInt32(out var n) ? n : Choices.DefaultDpi;
        return new ScanSettings(Text("scanner"), side, color, dpi);
    }

    private static IResult Embedded(string name)
    {
        if (name.Contains("..", StringComparison.Ordinal)) return Results.NotFound();
        var stream = Resources.Open(name);
        if (stream is null) return Results.NotFound();
        var type = Path.GetExtension(name) switch
        {
            ".js" => "text/javascript; charset=utf-8",
            ".css" => "text/css; charset=utf-8",
            ".svg" => "image/svg+xml",
            ".woff2" => "font/woff2",
            ".json" => "application/json; charset=utf-8",
            _ => "application/octet-stream",
        };
        return Results.Stream(stream, type);
    }

    /// <summary>La pagina, con il codice per l'API e il titolo.</summary>
    public static string Page(string secret, Brand brand)
    {
        using var stream = Resources.Open("pagina/index.html") ?? throw new InvalidOperationException("Manca la pagina");
        using var reader = new StreamReader(stream, Encoding.UTF8);
        return reader.ReadToEnd()
            .Replace("{{CODICE}}", WebUtility.HtmlEncode(secret))
            .Replace("{{TITOLO}}", WebUtility.HtmlEncode(brand.DisplayName));
    }
}
