using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Runtime.InteropServices;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace Scanner.Core;

/// <summary>Un errore del servizio dello studio: il codice HTTP (0 se il servizio non risponde) e il suo messaggio.</summary>
public sealed class ServiceError(int status, string message, Exception? inner = null) : Exception(message, inner)
{
    public int Status { get; } = status;

    /// <summary>Vero se conviene riprovare: il servizio non risponde, o ha un problema suo.</summary>
    public bool Transient => Status is 0 or >= 500;
}

/// <summary>Che cosa dice il servizio del codice, prima dell'abbinamento.</summary>
public sealed record PairingCheck(
    [property: JsonPropertyName("studio")] string Studio,
    [property: JsonPropertyName("nome")] string Name,
    [property: JsonPropertyName("scade")] DateTimeOffset Expires);

/// <summary>L'abbinamento fatto: il PC come lo conosce lo studio, e la credenziale.</summary>
public sealed record PairResult(
    [property: JsonPropertyName("dispositivo")] string Device,
    [property: JsonPropertyName("nome")] string Name,
    [property: JsonPropertyName("studio")] string Studio,
    [property: JsonPropertyName("credenziale")] string Credential);

/// <summary>Uno scanner come lo mostra la cartella: le scelte con i loro nomi.</summary>
public sealed record ScannerEntry(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("nome")] string Name,
    [property: JsonPropertyName("driver")] string Driver,
    [property: JsonPropertyName("lati")] IReadOnlyList<string> Sides,
    [property: JsonPropertyName("colori")] IReadOnlyList<string> Colors,
    [property: JsonPropertyName("dpi")] IReadOnlyList<int> Dpi,
    [property: JsonPropertyName("note")] bool Known);

/// <summary>Una richiesta dalla cartella: lo scanner e le scelte, niente del paziente.</summary>
public sealed record ScanRequest(
    [property: JsonPropertyName("id")] string Id,
    [property: JsonPropertyName("scanner")] string Scanner,
    [property: JsonPropertyName("nomeScanner")] string ScannerName,
    [property: JsonPropertyName("lato")] string Side,
    [property: JsonPropertyName("colori")] string Colors,
    [property: JsonPropertyName("dpi")] int Dpi,
    [property: JsonPropertyName("pagineMassime")] int MaxPages,
    [property: JsonPropertyName("megabyteMassimi")] int MaxMegabytes,
    [property: JsonPropertyName("scadenza")] DateTimeOffset Deadline);

/// <summary>
/// Le domande al servizio dello studio. Niente reindirizzamenti: la credenziale va solo all'indirizzo
/// dell'abbinamento. Il proxy è quello del sistema.
/// </summary>
public sealed class StudioService : IDisposable
{
    private static readonly JsonSerializerOptions Json = new() { DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull };
    private static readonly TimeSpan Short = TimeSpan.FromSeconds(30);
    private readonly HttpClient _http;

    public StudioService(Uri origin, string userAgent)
    {
        _http = new HttpClient(new SocketsHttpHandler
        {
            AllowAutoRedirect = false,
            ConnectTimeout = TimeSpan.FromSeconds(15),
            PooledConnectionLifetime = TimeSpan.FromMinutes(5),
        })
        {
            BaseAddress = origin,
            Timeout = Timeout.InfiniteTimeSpan,
        };
        _http.DefaultRequestHeaders.UserAgent.ParseAdd(userAgent);
    }

    public Task<PairingCheck> CheckAsync(string code, CancellationToken ct) =>
        PostAsync<PairingCheck>("api/programma-scanner/abbinamento/verifica", null, new { codice = code }, Short, ct);

    public Task<PairResult> PairAsync(string code, string computer, string system, string version, CancellationToken ct) =>
        PostAsync<PairResult>("api/programma-scanner/abbinamento", null,
            new { codice = code, computer, sistema = system, versione = version }, Short, ct);

    /// <summary>La domanda che aspetta una richiesta, al più per i secondi detti; con l'elenco degli scanner, se c'è.</summary>
    public async Task<ScanRequest?> WaitAsync(string credential, IReadOnlyList<ScannerEntry>? scanners, int seconds, CancellationToken ct) =>
        (await PostAsync<WaitAnswer>("api/programma-scanner/attesa", credential, new WaitBody(scanners, seconds),
            TimeSpan.FromSeconds(seconds + 20), ct)).Request;

    public Task SendAsync(string credential, string requestId, byte[] pdf, CancellationToken ct) =>
        PostAsync<JsonElement>($"api/programma-scanner/richieste/{Uri.EscapeDataString(requestId)}/documento", credential,
            new { contenuto = Convert.ToBase64String(pdf) }, TimeSpan.FromMinutes(10), ct);

    public Task FailAsync(string credential, string requestId, string code, string message, CancellationToken ct) =>
        PostAsync<JsonElement>($"api/programma-scanner/richieste/{Uri.EscapeDataString(requestId)}/errore", credential,
            new { codice = code, messaggio = message }, Short, ct);

    public Task UnpairAsync(string credential, CancellationToken ct) =>
        PostAsync<JsonElement>("api/programma-scanner/togli", credential, new { }, Short, ct);

    private async Task<T> PostAsync<T>(string path, string? credential, object body, TimeSpan limit, CancellationToken ct)
    {
        using var timeout = CancellationTokenSource.CreateLinkedTokenSource(ct);
        timeout.CancelAfter(limit);
        using var request = new HttpRequestMessage(HttpMethod.Post, path)
        {
            Content = JsonContent.Create(body, body.GetType(), options: Json),
        };
        if (credential is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", credential);
        try
        {
            using var response = await _http.SendAsync(request, timeout.Token);
            if (!response.IsSuccessStatusCode)
                throw new ServiceError((int)response.StatusCode, await MessageAsync(response, timeout.Token));
            return await response.Content.ReadFromJsonAsync<T>(Json, timeout.Token) ?? throw new JsonException("Risposta vuota.");
        }
        catch (OperationCanceledException e) when (!ct.IsCancellationRequested)
        {
            throw new ServiceError(0, "Il servizio dello studio non ha risposto in tempo.", e);
        }
        catch (HttpRequestException e)
        {
            throw new ServiceError(0, $"Il servizio dello studio non si raggiunge ({e.Message}).", e);
        }
        catch (JsonException e)
        {
            throw new ServiceError(0, "Il servizio dello studio ha dato una risposta che il programma non capisce.", e);
        }
    }

    /// <summary>Il messaggio del servizio, in italiano, quando c'è.</summary>
    private static async Task<string> MessageAsync(HttpResponseMessage response, CancellationToken ct)
    {
        try
        {
            var body = await response.Content.ReadFromJsonAsync<JsonElement>(ct);
            if (body.ValueKind == JsonValueKind.Object && body.TryGetProperty("errore", out var e)
                && e.ValueKind == JsonValueKind.String && e.GetString() is { Length: > 0 } text)
                return text;
        }
        catch (Exception x) when (x is JsonException or NotSupportedException or HttpRequestException)
        {
            // Una risposta senza JSON: per esempio da un proxy.
        }
        return $"Il servizio dello studio ha risposto con l'errore {(int)response.StatusCode}.";
    }

    public void Dispose() => _http.Dispose();

    private sealed record WaitBody(
        [property: JsonPropertyName("scanner")] IReadOnlyList<ScannerEntry>? Scanners,
        [property: JsonPropertyName("secondi")] int Seconds);

    private sealed record WaitAnswer([property: JsonPropertyName("richiesta")] ScanRequest? Request);
}

/// <summary>L'ultima richiesta dalla cartella e com'è andata.</summary>
public sealed record LinkRequest(DateTimeOffset When, string Scanner, bool Done, string Outcome);

/// <summary>Il collegamento come lo mostra la pagina del programma: senza la credenziale.</summary>
public sealed record LinkStatus(
    string? Service,
    string? Studio,
    string? Name,
    DateTimeOffset? PairedAt,
    bool Connected,
    DateTimeOffset? LastContact,
    string? Problem,
    DateTimeOffset? ProblemSince,
    LinkRequest? Last)
{
    public bool Paired => Service is not null;
}

/// <summary>Le impostazioni del collegamento; i tempi si accorciano nelle prove.</summary>
public sealed record StudioLinkOptions
{
    /// <summary>I nomi di dominio dei servizi a cui il programma si abbina, oltre al computer stesso.</summary>
    public IReadOnlyCollection<string> AllowedHosts { get; init; } = [];
    public string UserAgent { get; init; } = "programma-per-lo-scanner";
    public string Computer { get; init; } = Environment.MachineName;
    public string SystemName { get; init; } = RuntimeInformation.OSDescription;
    public string Version { get; init; } = "0.0.0";
    /// <summary>Quanto resta aperta la domanda al servizio: al più 25 secondi.</summary>
    public int WaitSeconds { get; init; } = 25;
    /// <summary>Ogni quanto si rimanda l'elenco degli scanner, anche se nessuno lo aggiorna.</summary>
    public TimeSpan ListEvery { get; init; } = TimeSpan.FromMinutes(5);
    /// <summary>L'attesa prima di riprovare, dopo n tentativi non riusciti: 4, 8, 16, 32, poi 60 secondi.</summary>
    public Func<int, TimeSpan> Backoff { get; init; } = n => TimeSpan.FromSeconds(Math.Min(60, 2 << Math.Min(n, 5)));
}

/// <summary>
/// Il collegamento con lo studio (D433). Finché il PC è abbinato, il programma chiede al servizio se
/// c'è una scansione da fare, con domande che restano aperte fino a 25 secondi; la fa e manda il
/// PDF, oppure dice perché non è riuscita. L'elenco degli scanner, con le loro scelte, va al
/// servizio all'inizio, ogni 5 minuti e quando chi usa la pagina del programma lo aggiorna. Se il
/// servizio non risponde, il programma riprova da solo; se l'abbinamento è stato tolto, lo
/// cancella anche dal PC.
/// </summary>
public sealed class StudioLink : IAsyncDisposable
{
    private const string Removed =
        "L'abbinamento è stato tolto dallo studio: per scansionare dalla cartella, il PC va abbinato di nuovo.";

    private readonly ScanService _scans;
    private readonly PairingStore _store;
    private readonly StudioLinkOptions _options;
    private readonly Lock _lock = new();
    private readonly SemaphoreSlim _change = new(1, 1);
    private Pairing? _pairing;
    private StudioService? _service;
    private CancellationTokenSource? _stop;
    private Task _loop = Task.CompletedTask;
    private CancellationTokenSource? _waiting;
    private volatile bool _listWanted = true;
    private bool _connected;
    private DateTimeOffset? _lastContact;
    private string? _problem;
    private DateTimeOffset? _problemSince;
    private LinkRequest? _last;

    /// <summary>I problemi da mostrare fra gli errori recenti della pagina.</summary>
    public event Action<string>? Reported;

    public StudioLink(ScanService scans, PairingStore store, StudioLinkOptions options)
    {
        _scans = scans;
        _store = store;
        _options = options;
        try
        {
            _pairing = store.Load();
            if (_pairing is not null && !PairingText.Allowed(new Uri(_pairing.Service), options.AllowedHosts))
            {
                _pairing = null;
                Problem("L'abbinamento salvato porta a un servizio a cui questo programma non si abbina: il PC va abbinato di nuovo.");
            }
        }
        catch (Exception e) when (e is JsonException or IOException or UnauthorizedAccessException)
        {
            Problem($"L'abbinamento salvato su questo PC non si legge ({e.Message}): il PC va abbinato di nuovo.");
        }
    }

    public LinkStatus Status
    {
        get
        {
            lock (_lock)
                return new LinkStatus(_pairing?.Service, _pairing?.Studio, _pairing?.Name, _pairing?.PairedAt,
                    _pairing is not null && _connected, _lastContact, _problem, _problemSince, _last);
        }
    }

    /// <summary>Avvia il collegamento, se il PC è abbinato e non è già avviato.</summary>
    public void Start()
    {
        lock (_lock)
        {
            if (_pairing is null || !_loop.IsCompleted) return;
            _service ??= new StudioService(new Uri(_pairing.Service), _options.UserAgent);
            _stop = new CancellationTokenSource();
            _listWanted = true;
            var (pairing, service, stop) = (_pairing, _service, _stop.Token);
            _loop = Task.Run(() => RunAsync(pairing, service, stop));
        }
    }

    public async Task StopAsync()
    {
        CancellationTokenSource? stop;
        Task loop;
        lock (_lock)
        {
            (stop, _stop) = (_stop, null);
            loop = _loop;
        }
        stop?.Cancel();
        await loop;
        stop?.Dispose();
    }

    /// <summary>L'elenco degli scanner è cambiato: va al servizio subito, senza aspettare la fine della domanda.</summary>
    public void ListChanged()
    {
        _listWanted = true;
        lock (_lock) _waiting?.Cancel();
    }

    /// <summary>Lo studio e il nome del PC per il codice incollato, senza usarlo: chi sbaglia testo se ne accorge prima.</summary>
    public async Task<(Uri Service, PairingCheck Check)> CheckAsync(string text, CancellationToken ct)
    {
        var (origin, code) = PairingText.Parse(text, _options.AllowedHosts);
        using var service = new StudioService(origin, _options.UserAgent);
        try
        {
            return (origin, await service.CheckAsync(code, ct));
        }
        catch (ServiceError e)
        {
            throw ForPage(e);
        }
    }

    /// <summary>L'abbinamento con il codice: il servizio dà la credenziale, che resta nel file sul PC.</summary>
    public async Task<LinkStatus> PairAsync(string text)
    {
        var (origin, code) = PairingText.Parse(text, _options.AllowedHosts);
        await _change.WaitAsync();
        try
        {
            lock (_lock)
                if (_pairing is not null)
                    throw new ScanError("scelta", "Il programma è già abbinato: per abbinarlo di nuovo, prima tolga l'abbinamento.");
            Pairing pairing;
            using (var service = new StudioService(origin, _options.UserAgent))
            {
                PairResult result;
                try
                {
                    result = await service.PairAsync(code, Cut(_options.Computer, 100), Cut(_options.SystemName, 100),
                        Cut(_options.Version, 40), CancellationToken.None);
                }
                catch (ServiceError e)
                {
                    throw ForPage(e);
                }
                pairing = new Pairing(origin.ToString(), result.Device, result.Name, result.Studio, result.Credential, DateTimeOffset.Now);
                try
                {
                    _store.Save(pairing);
                }
                catch (Exception e) when (e is IOException or UnauthorizedAccessException)
                {
                    // Il codice è già usato: senza il file l'abbinamento si perderebbe alla chiusura. Si toglie anche dal servizio.
                    try
                    {
                        await service.UnpairAsync(result.Credential, CancellationToken.None);
                    }
                    catch (ServiceError)
                    {
                        // Il PC resta fra quelli di Strumenti, da dove l'amministratore lo toglie.
                    }
                    throw new ScanError("file", $"L'abbinamento non si salva su questo PC ({e.Message}): serve un codice nuovo da Strumenti.", e);
                }
            }
            lock (_lock)
            {
                _pairing = pairing;
                (_connected, _lastContact, _problem, _problemSince, _last) = (false, null, null, null, null);
            }
            Start();
            return Status;
        }
        finally
        {
            _change.Release();
        }
    }

    /// <summary>Toglie l'abbinamento dal PC e, se lo raggiunge, dal servizio. Vero se il servizio l'ha saputo.</summary>
    public async Task<bool> UnpairAsync()
    {
        await _change.WaitAsync();
        try
        {
            Pairing pairing;
            lock (_lock) pairing = _pairing ?? throw new ScanError("scelta", "Il programma non è abbinato.");
            await StopAsync();
            var informed = true;
            using (var service = new StudioService(new Uri(pairing.Service), _options.UserAgent))
            {
                try
                {
                    await service.UnpairAsync(pairing.Credential, CancellationToken.None);
                }
                catch (ServiceError e) when (e.Status != 401)
                {
                    informed = false;
                    Report("L'abbinamento è tolto da questo PC, ma il servizio dello studio non l'ha saputo: " + e.Message);
                }
            }
            Forget(null);
            return informed;
        }
        finally
        {
            _change.Release();
        }
    }

    public async ValueTask DisposeAsync()
    {
        await StopAsync();
        lock (_lock)
        {
            _service?.Dispose();
            _service = null;
        }
    }

    private async Task RunAsync(Pairing pairing, StudioService service, CancellationToken stop)
    {
        IReadOnlyList<ScannerEntry>? list = null;
        var listedAt = DateTimeOffset.MinValue;
        var failures = 0;
        var contacted = false;
        while (!stop.IsCancellationRequested)
        {
            try
            {
                if ((_listWanted || DateTimeOffset.UtcNow - listedAt >= _options.ListEvery) && !_scans.Busy)
                {
                    _listWanted = false;
                    list = await ListAsync(stop);
                    listedAt = DateTimeOffset.UtcNow;
                }
                ScanRequest? request;
                using (var wait = CancellationTokenSource.CreateLinkedTokenSource(stop))
                {
                    lock (_lock) _waiting = wait;
                    try
                    {
                        if (_listWanted && !_scans.Busy) continue;
                        // La prima domanda torna subito: la pagina vede presto che il collegamento c'è.
                        request = await service.WaitAsync(pairing.Credential, list, contacted ? _options.WaitSeconds : 0, wait.Token);
                    }
                    catch (OperationCanceledException) when (!stop.IsCancellationRequested)
                    {
                        continue; // L'elenco è cambiato: si rifà la domanda con quello nuovo.
                    }
                    finally
                    {
                        lock (_lock) _waiting = null;
                    }
                }
                list = null;
                failures = 0;
                contacted = true;
                Contact();
                if (request is not null) await HandleAsync(pairing, service, request, stop);
            }
            catch (ServiceError e) when (e.Status == 401)
            {
                Forget(Removed);
                return;
            }
            catch (OperationCanceledException) when (stop.IsCancellationRequested)
            {
                return;
            }
            catch (Exception e)
            {
                // Il servizio non risponde, o un errore imprevisto: si riprova più tardi, senza fermarsi.
                failures++;
                contacted = false;
                Trouble(e is ServiceError ? e.Message : "Errore del programma: " + e.Message);
                try
                {
                    await Task.Delay(_options.Backoff(failures), stop);
                }
                catch (OperationCanceledException)
                {
                    return;
                }
            }
        }
    }

    /// <summary>Gli scanner con le loro scelte, nei limiti che il servizio accetta.</summary>
    private async Task<IReadOnlyList<ScannerEntry>> ListAsync(CancellationToken ct)
    {
        IReadOnlyList<DeviceInfo> devices;
        try
        {
            devices = await _scans.ListAsync(ct);
        }
        catch (ScanError e)
        {
            Report("Elenco degli scanner per lo studio: " + e.Message);
            return [];
        }
        var entries = new List<ScannerEntry>();
        foreach (var d in devices.Where(d => d.Id.Length is > 0 and <= 300).Take(20))
        {
            DeviceCaps caps;
            try
            {
                caps = await _scans.CapsAsync(d.Id, ct);
            }
            catch (ScanError)
            {
                caps = new DeviceCaps(Choices.Sources, Choices.Colors, Choices.Dpi, false);
            }
            var name = d.Name.Trim();
            entries.Add(new ScannerEntry(d.Id, Cut(name.Length > 0 ? name : d.Id, 200), Cut(d.Driver, 20),
                caps.Sources.Distinct().Select(Names.Side).ToList(),
                caps.Colors.Distinct().Select(Names.Color).ToList(),
                caps.Dpi.Where(Choices.Dpi.Contains).Distinct().ToList(),
                caps.Known));
        }
        return entries;
    }

    /// <summary>Una richiesta: la scansione e il PDF, oppure l'errore, entro la scadenza.</summary>
    private async Task HandleAsync(Pairing pairing, StudioService service, ScanRequest r, CancellationToken stop)
    {
        using var limit = CancellationTokenSource.CreateLinkedTokenSource(stop);
        var left = r.Deadline - DateTimeOffset.UtcNow;
        limit.CancelAfter(left > TimeSpan.Zero ? left : TimeSpan.Zero);
        var done = false;
        string outcome;
        try
        {
            try
            {
                if (!Names.Sides.TryGetValue(r.Side, out var side) || !Names.Colors.TryGetValue(r.Colors, out var color))
                    throw new ScanError("scelta", "La richiesta ha un lato o dei colori che il programma non conosce: va aggiornato il programma.");
                var result = await _scans.ScanAsync(new ScanSettings(r.Scanner, side, color, r.Dpi), limit.Token);
                if (result.Pages > r.MaxPages)
                    throw new ScanError("troppe-pagine",
                        $"Le pagine scansionate sono {result.Pages}: in un documento al più {r.MaxPages}. Le divida in più scansioni.");
                if (result.Pdf.Length > r.MaxMegabytes * 1024L * 1024)
                    throw new ScanError("troppo-grande",
                        $"Il PDF è di {Math.Ceiling(result.Pdf.Length / 1048576.0)} MB: al più {r.MaxMegabytes} MB. Scelga una risoluzione più bassa, oppure i grigi o il bianco e nero.");
                await RetryAsync(() => service.SendAsync(pairing.Credential, r.Id, result.Pdf, limit.Token), limit.Token);
                done = true;
                outcome = result.Pages == 1 ? "1 pagina mandata alla cartella." : $"{result.Pages} pagine mandate alla cartella.";
            }
            catch (ScanError e)
            {
                if (e.Code == "scanner") _listWanted = true;
                outcome = "non riuscita: " + e.Message;
                Report($"Scansione con «{r.ScannerName}» {outcome}");
                await RetryAsync(() => service.FailAsync(pairing.Credential, r.Id, e.Code, Cut(e.Message, 500), limit.Token), limit.Token);
            }
        }
        catch (ServiceError e) when (e.Status is >= 400 and < 500 and not 401)
        {
            // Annullata da chi l'aveva chiesta, già scaduta, o un documento che il servizio non accetta.
            outcome = "non mandata: " + e.Message.TrimEnd('.') + ".";
            Report($"Scansione con «{r.ScannerName}» {outcome}");
        }
        catch (OperationCanceledException) when (!stop.IsCancellationRequested)
        {
            outcome = "non mandata: il tempo per mandare il documento è finito.";
            Report($"Scansione con «{r.ScannerName}» {outcome}");
        }
        lock (_lock) _last = new LinkRequest(DateTimeOffset.Now, r.ScannerName, done, outcome);
    }

    /// <summary>Riprova finché il servizio non risponde, entro la scadenza della richiesta.</summary>
    private async Task RetryAsync(Func<Task> send, CancellationToken ct)
    {
        for (var n = 1; ; n++)
        {
            try
            {
                await send();
                Contact();
                return;
            }
            catch (ServiceError e) when (e.Transient)
            {
                Trouble(e.Message);
                await Task.Delay(_options.Backoff(n), ct);
            }
        }
    }

    private void Contact()
    {
        lock (_lock)
        {
            _connected = true;
            _lastContact = DateTimeOffset.Now;
            (_problem, _problemSince) = (null, null);
        }
    }

    /// <summary>Il collegamento non c'è: il problema si mostra, e va fra gli errori recenti quando cambia.</summary>
    private void Trouble(string message)
    {
        bool changed;
        lock (_lock)
        {
            changed = _problem != message;
            _connected = false;
            _problemSince ??= DateTimeOffset.Now;
            _problem = message;
        }
        if (changed) Report(message);
    }

    private void Problem(string message)
    {
        _problem = message;
        _problemSince = DateTimeOffset.Now;
    }

    /// <summary>Il PC non è più abbinato: il file si cancella, e la pagina dice perché.</summary>
    private void Forget(string? why)
    {
        try
        {
            _store.Delete();
        }
        catch (Exception e) when (e is IOException or UnauthorizedAccessException)
        {
            Report($"Il file dell'abbinamento non si cancella ({e.Message}): lo tolga a mano da {_store.Dir}.");
        }
        lock (_lock)
        {
            _pairing = null;
            _service?.Dispose();
            _service = null;
            (_connected, _lastContact, _last) = (false, null, null);
            _problem = why;
            _problemSince = why is null ? null : DateTimeOffset.Now;
        }
        if (why is not null) Report(why);
    }

    private void Report(string message) => Reported?.Invoke(message);

    private static ScanError ForPage(ServiceError e) =>
        new(e.Transient ? "collegamento" : "abbinamento", e.Message.TrimEnd('.') + ".", e);

    private static string Cut(string text, int max) => text.Length <= max ? text : text[..max];
}
