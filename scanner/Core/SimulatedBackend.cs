using NAPS2.Images;
using NAPS2.Images.Skia;
using NAPS2.ImportExport;
using NAPS2.Scan;
using NAPS2.Scan.Exceptions;
using SkiaSharp;

namespace Scanner.Core;

/// <summary>
/// Lo scanner simulato (regola 7): due apparecchi inventati che restituiscono pagine disegnate dal
/// programma, passate da NAPS2 come quelle vere, fino al PDF. Serve alle prove e a provare il
/// programma senza uno scanner.
/// </summary>
public sealed class SimulatedBackend(int feederSheets = 3) : IScanBackend, IDisposable
{
    public const string FlatbedId = "simulato-vetro";
    public const string FeederId = "simulato-alimentatore";

    private readonly ScanningContext _context = new(new SkiaImageContext());

    public string Kind => "simulato";

    public Task<IReadOnlyList<DeviceInfo>> ListAsync(CancellationToken ct) =>
        Task.FromResult<IReadOnlyList<DeviceInfo>>(
        [
            new(FlatbedId, "Scanner simulato con il vetro", "simulato"),
            new(FeederId, "Scanner simulato con l'alimentatore e il fronte-retro", "simulato"),
        ]);

    public Task<DeviceCaps> CapsAsync(DeviceInfo device, CancellationToken ct) =>
        Task.FromResult(device.Id == FlatbedId
            ? new DeviceCaps([Source.Flatbed], Choices.Colors, Choices.Dpi, true)
            : new DeviceCaps(Choices.Sources, Choices.Colors, Choices.Dpi, true));

    public async Task<ScanResult> ScanAsync(DeviceInfo device, ScanSettings settings, CancellationToken ct)
    {
        var sheets = settings.Source == Source.Flatbed ? 1 : feederSheets;
        if (sheets == 0) throw new DeviceFeederEmptyException();
        var sides = settings.Source == Source.Duplex ? 2 : 1;
        var total = sheets * sides;
        var pages = new List<ProcessedImage>();
        try
        {
            for (var n = 1; n <= total; n++)
            {
                ct.ThrowIfCancellationRequested();
                pages.Add(await RenderAsync(n, total, sides == 2 ? (n % 2 == 1 ? "fronte" : "retro") : null, settings, ct));
            }
            return await Pdf.WriteAsync(_context, pages, ct);
        }
        finally
        {
            foreach (var page in pages) page.Dispose();
        }
    }

    /// <summary>Una pagina A4 alla risoluzione chiesta, nei colori chiesti, letta da NAPS2 come un file.</summary>
    private async Task<ProcessedImage> RenderAsync(int number, int total, string? side, ScanSettings settings, CancellationToken ct)
    {
        var width = (int)Math.Round(210 / 25.4 * settings.Dpi);
        var height = (int)Math.Round(297 / 25.4 * settings.Dpi);
        using var bitmap = new SKBitmap(width, height, SKColorType.Rgb888x, SKAlphaType.Opaque);
        using (var canvas = new SKCanvas(bitmap))
        {
            canvas.Clear(SKColors.White);
            var unit = settings.Dpi / 25.4f; // punti per millimetro
            using var band = new SKPaint { Color = new SKColor(0x4D, 0x6B, 0xFE) };
            canvas.DrawRect(20 * unit, 20 * unit, 170 * unit, 12 * unit, band);
            using var ink = new SKPaint { Color = SKColors.Black, IsAntialias = true };
            using var font = new SKFont(SKTypeface.Default, 6 * unit);
            canvas.DrawText("Scanner simulato", 20 * unit, 50 * unit, SKTextAlign.Left, font, ink);
            canvas.DrawText($"Pagina {number} di {total}" + (side is null ? "" : $" ({side})"), 20 * unit, 62 * unit, SKTextAlign.Left, font, ink);
            using var line = new SKPaint { Color = SKColors.Gray, StrokeWidth = 0.4f * unit };
            for (var y = 80; y < 270; y += 10) canvas.DrawLine(20 * unit, y * unit, 190 * unit, y * unit, line);
        }
        // Il bianco e nero lo fa lo scanner, con una soglia: Skia non ha le immagini a 1 bit.
        using var pixels = settings.Color == ColorMode.Color ? bitmap.Copy() : bitmap.Copy(SKColorType.Gray8);
        if (settings.Color == ColorMode.BlackWhite)
        {
            var span = pixels.GetPixelSpan();
            for (var i = 0; i < span.Length; i++) span[i] = span[i] < 128 ? (byte)0 : (byte)255;
            pixels.NotifyPixelsChanged();
        }
        using IMemoryImage image = new SkiaImage(pixels.Copy());
        image.SetResolution(settings.Dpi, settings.Dpi);
        // Come uno scanner: JPEG per i colori e i grigi, senza perdita per il bianco e nero.
        var format = settings.Color == ColorMode.BlackWhite ? ImageFileFormat.Png : ImageFileFormat.Jpeg;
        using var stream = image.SaveToMemoryStream(format);
        stream.Position = 0;
        await foreach (var page in new ImageImporter(_context).Import(stream).WithCancellation(ct))
        {
            // Come per le pagine di uno scanner, NAPS2 deve sapere se la pagina è in bianco e nero:
            // il PDF la scrive allora a 1 bit.
            if (page.Storage is IMemoryImage memory) memory.UpdateLogicalPixelFormat();
            return page;
        }
        throw new ScanError("simulato", "La pagina simulata non è stata letta.");
    }

    public void Dispose() => _context.Dispose();
}
