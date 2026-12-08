using System.Text;
using NAPS2.Images;
using NAPS2.Images.Skia;
using NAPS2.Scan;

namespace Scanner.Core;

/// <summary>
/// Gli scanner veri, con NAPS2 SDK. Su Windows i driver WIA e TWAIN (TWAIN con il programma a
/// 32 bit di NAPS2), su macOS e Linux gli scanner di rete con eSCL; su Linux anche SANE.
/// </summary>
public sealed class Naps2Backend : IScanBackend, IDisposable
{
    private readonly ScanningContext _context;
    private readonly Dictionary<string, ScanDevice> _devices = [];
    private readonly Lock _lock = new();

    public Naps2Backend()
    {
        _context = new ScanningContext(new SkiaImageContext());
        if (OperatingSystem.IsWindows()) _context.SetUpWin32Worker();
    }

    public string Kind => "NAPS2";

    /// <summary>I driver che il programma prova, per sistema.</summary>
    public static IReadOnlyList<Driver> Drivers() =>
        OperatingSystem.IsWindows() ? [Driver.Wia, Driver.Twain, Driver.Escl]
        : OperatingSystem.IsLinux() ? [Driver.Sane, Driver.Escl]
        : [Driver.Escl];

    public static string DriverLabel(Driver driver) => driver switch
    {
        Driver.Wia => "WIA",
        Driver.Twain => "TWAIN",
        Driver.Escl => "rete (eSCL)",
        Driver.Sane => "SANE",
        Driver.Apple => "Apple",
        _ => driver.ToString(),
    };

    public async Task<IReadOnlyList<DeviceInfo>> ListAsync(CancellationToken ct)
    {
        var controller = new ScanController(_context);
        var found = new List<DeviceInfo>();
        var errors = new List<Exception>();
        foreach (var driver in Drivers())
        {
            try
            {
                foreach (var device in await controller.GetDeviceList(driver))
                {
                    var id = IdFor(device);
                    lock (_lock) _devices[id] = device;
                    found.Add(new DeviceInfo(id, device.Name, DriverLabel(driver)));
                }
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                // Un driver che manca o non risponde non toglie gli scanner degli altri.
                errors.Add(e);
            }
            ct.ThrowIfCancellationRequested();
        }
        if (found.Count == 0 && errors.Count == Drivers().Count) throw errors[0];
        return found;
    }

    public async Task<DeviceCaps> CapsAsync(DeviceInfo device, CancellationToken ct)
    {
        ScanCaps? caps;
        try
        {
            caps = await new ScanController(_context).GetCaps(Find(device), ct);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            caps = null; // Non tutti i driver le dicono: allora si offre tutto.
        }
        return MapCaps(caps);
    }

    public async Task<ScanResult> ScanAsync(DeviceInfo device, ScanSettings settings, CancellationToken ct)
    {
        var controller = new ScanController(_context) { PropagateErrors = true };
        var options = new ScanOptions
        {
            Device = Find(device),
            PaperSource = settings.Source switch
            {
                Source.Flatbed => PaperSource.Flatbed,
                Source.Feeder => PaperSource.Feeder,
                _ => PaperSource.Duplex,
            },
            BitDepth = settings.Color switch
            {
                ColorMode.Color => BitDepth.Color,
                ColorMode.Gray => BitDepth.Grayscale,
                _ => BitDepth.BlackAndWhite,
            },
            Dpi = settings.Dpi,
            PageSize = PageSize.A4,
            UseNativeUI = false,
        };
        var pages = new List<ProcessedImage>();
        try
        {
            await foreach (var page in controller.Scan(options, ct)) pages.Add(page);
            return await Pdf.WriteAsync(_context, pages, ct);
        }
        finally
        {
            foreach (var page in pages) page.Dispose();
        }
    }

    /// <summary>Le capacità di NAPS2 ridotte alle scelte del programma. Senza capacità, tutte.</summary>
    public static DeviceCaps MapCaps(ScanCaps? caps)
    {
        var paper = caps?.PaperSourceCaps;
        var perSource = new List<PerSourceCaps?>();
        var sources = new List<Source>();
        if (paper is not null)
        {
            if (paper.SupportsFlatbed) { sources.Add(Source.Flatbed); perSource.Add(caps!.FlatbedCaps); }
            if (paper.SupportsFeeder) { sources.Add(Source.Feeder); perSource.Add(caps!.FeederCaps); }
            if (paper.SupportsDuplex) { sources.Add(Source.Duplex); perSource.Add(caps!.DuplexCaps); }
        }
        if (sources.Count == 0) return new DeviceCaps(Choices.Sources, Choices.Colors, Choices.Dpi, false);
        var bit = perSource.Select(p => p?.BitDepthCaps).Where(b => b is not null).ToList();
        var colors = bit.Count == 0 ? Choices.Colors : Choices.Colors.Where(c => bit.Any(b => c switch
        {
            ColorMode.Color => b!.SupportsColor,
            ColorMode.Gray => b!.SupportsGrayscale,
            _ => b!.SupportsBlackAndWhite,
        })).ToList();
        var dpiValues = perSource.SelectMany(p => p?.DpiCaps?.Values ?? []).ToHashSet();
        var dpi = dpiValues.Count == 0 ? Choices.Dpi : Choices.Dpi.Where(dpiValues.Contains).ToList();
        return new DeviceCaps(sources, colors.Count == 0 ? Choices.Colors : colors, dpi.Count == 0 ? Choices.Dpi : dpi, true);
    }

    private ScanDevice Find(DeviceInfo device)
    {
        lock (_lock)
            return _devices.TryGetValue(device.Id, out var d) ? d
                : throw new ScanError("scanner", "Lo scanner scelto non c'è più: aggiorni l'elenco.");
    }

    private static string IdFor(ScanDevice device) =>
        Convert.ToBase64String(Encoding.UTF8.GetBytes($"{device.Driver}\n{device.ID}"))
            .TrimEnd('=').Replace('+', '-').Replace('/', '_');

    public void Dispose() => _context.Dispose();
}
