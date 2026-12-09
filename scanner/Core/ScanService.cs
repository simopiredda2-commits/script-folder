using NAPS2.Scan.Exceptions;

namespace Scanner.Core;

/// <summary>
/// Il servizio che la pagina usa: elenca gli scanner, controlla le scelte e fa una scansione alla
/// volta. Gli errori arrivano come <see cref="ScanError"/>, con un messaggio in italiano.
/// </summary>
public sealed class ScanService(IScanBackend backend)
{
    private readonly SemaphoreSlim _busy = new(1, 1);
    private readonly Lock _lock = new();
    private Dictionary<string, DeviceInfo> _devices = [];

    public string Kind => backend.Kind;

    /// <summary>Vero mentre una scansione è in corso.</summary>
    public bool Busy => _busy.CurrentCount == 0;

    public async Task<IReadOnlyList<DeviceInfo>> ListAsync(CancellationToken ct)
    {
        IReadOnlyList<DeviceInfo> list;
        try
        {
            list = await backend.ListAsync(ct);
        }
        catch (Exception e) when (e is not OperationCanceledException and not ScanError)
        {
            throw Translate(e);
        }
        lock (_lock) _devices = list.ToDictionary(d => d.Id);
        return list;
    }

    public async Task<DeviceCaps> CapsAsync(string deviceId, CancellationToken ct)
    {
        var device = await FindAsync(deviceId, ct);
        try
        {
            return await backend.CapsAsync(device, ct);
        }
        catch (Exception e) when (e is not OperationCanceledException and not ScanError)
        {
            throw Translate(e);
        }
    }

    public async Task<ScanResult> ScanAsync(ScanSettings settings, CancellationToken ct)
    {
        if (!Choices.Sources.Contains(settings.Source) || !Choices.Colors.Contains(settings.Color))
            throw new ScanError("scelta", "La scelta del lato o dei colori non è valida.");
        if (!Choices.Dpi.Contains(settings.Dpi))
            throw new ScanError("scelta", $"La risoluzione deve essere una di queste: {string.Join(", ", Choices.Dpi)} punti per pollice.");
        if (!await _busy.WaitAsync(0, ct))
            throw new ScanError("occupato", "Una scansione è già in corso: aspetti che finisca.");
        try
        {
            var device = await FindAsync(settings.DeviceId, ct);
            var caps = await backend.CapsAsync(device, ct);
            if (caps.Known && !caps.Sources.Contains(settings.Source))
                throw new ScanError("scelta", settings.Source switch
                {
                    Source.Flatbed => "Questo scanner non ha il vetro.",
                    Source.Feeder => "Questo scanner non ha l'alimentatore.",
                    _ => "Questo scanner non scansiona fronte e retro.",
                });
            if (caps.Known && !caps.Colors.Contains(settings.Color))
                throw new ScanError("scelta", "Questo scanner non offre questi colori.");
            if (caps.Known && !caps.Dpi.Contains(settings.Dpi))
                throw new ScanError("scelta", "Questo scanner non offre questa risoluzione.");
            ScanResult result;
            try
            {
                result = await backend.ScanAsync(device, settings, ct);
            }
            catch (Exception e) when (e is not OperationCanceledException and not ScanError)
            {
                throw Translate(e);
            }
            if (result.Pages == 0)
                throw new ScanError("vuoto", settings.Source == Source.Flatbed
                    ? "Lo scanner non ha restituito pagine: controlli che il foglio sia sul vetro."
                    : "Lo scanner non ha restituito pagine: controlli che i fogli siano nell'alimentatore.");
            return result;
        }
        finally
        {
            _busy.Release();
        }
    }

    private async Task<DeviceInfo> FindAsync(string id, CancellationToken ct)
    {
        lock (_lock)
            if (_devices.TryGetValue(id, out var known)) return known;
        // L'elenco può essere vecchio: lo scanner acceso dopo, o il programma riaperto.
        var list = await ListAsync(ct);
        return list.FirstOrDefault(d => d.Id == id)
            ?? throw new ScanError("scanner", "Lo scanner scelto non c'è più: controlli che sia acceso e collegato, poi aggiorni l'elenco.");
    }

    /// <summary>Gli errori dei driver, in parole semplici. Il testo tecnico resta nell'eccezione interna.</summary>
    public static ScanError Translate(Exception e) => e switch
    {
        DeviceFeederEmptyException => new("carta", "Nell'alimentatore non ci sono fogli.", e),
        DevicePaperJamException => new("inceppato", "La carta si è inceppata: la tolga e riprovi.", e),
        DeviceBusyException => new("occupato", "Lo scanner è occupato da un altro programma.", e),
        DeviceOfflineException => new("spento", "Lo scanner non risponde: controlli che sia acceso e collegato.", e),
        DeviceException => new("scanner", "Lo scanner ha dato un errore: " + e.Message, e),
        ScanDriverException => new("driver", "Il driver dello scanner ha dato un errore: " + e.Message, e),
        _ => new("errore", "La scansione non è riuscita: " + e.Message, e),
    };
}
