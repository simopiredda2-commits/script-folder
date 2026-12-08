using NAPS2.Images;
using NAPS2.Pdf;
using NAPS2.Scan;

namespace Scanner.Core;

/// <summary>Le pagine in un PDF, in memoria: nessun file sul disco.</summary>
public static class Pdf
{
    public static async Task<ScanResult> WriteAsync(ScanningContext context, IReadOnlyList<ProcessedImage> pages, CancellationToken ct)
    {
        ct.ThrowIfCancellationRequested();
        if (pages.Count == 0) return new ScanResult([], 0);
        using var stream = new MemoryStream();
        var exporter = new PdfExporter(context);
        if (!await exporter.Export(stream, pages.ToList()))
            throw new ScanError("pdf", "Il PDF non è stato creato.");
        return new ScanResult(stream.ToArray(), pages.Count);
    }
}
