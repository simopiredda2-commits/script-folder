using System.Text;
using NAPS2.Scan;
using PdfSharpCore.Pdf.IO;
using Scanner.Core;
using Xunit;

namespace Scanner.Tests;

public class ScansioneSimulataTests
{
    private static ScanService Service(int sheets = 3) => new(new SimulatedBackend(sheets));

    private static async Task<ScanResult> Scan(ScanService service, string device, Source source, ColorMode color = ColorMode.Color, int dpi = 150)
    {
        await service.ListAsync(CancellationToken.None);
        return await service.ScanAsync(new ScanSettings(device, source, color, dpi), CancellationToken.None);
    }

    [Fact]
    public async Task Elenca_i_due_scanner_simulati()
    {
        var list = await Service().ListAsync(CancellationToken.None);
        Assert.Equal([SimulatedBackend.FlatbedId, SimulatedBackend.FeederId], list.Select(d => d.Id));
        Assert.All(list, d => Assert.Equal("simulato", d.Driver));
    }

    [Theory]
    [InlineData(SimulatedBackend.FlatbedId, Source.Flatbed, 1)]
    [InlineData(SimulatedBackend.FeederId, Source.Feeder, 3)]
    [InlineData(SimulatedBackend.FeederId, Source.Duplex, 6)]
    public async Task Il_PDF_ha_una_pagina_A4_per_lato_scansionato(string device, Source source, int pages)
    {
        var result = await Scan(Service(), device, source);
        Assert.Equal(pages, result.Pages);
        Assert.StartsWith("%PDF-", Encoding.ASCII.GetString(result.Pdf, 0, 5));
        using var doc = PdfReader.Open(new MemoryStream(result.Pdf), PdfDocumentOpenMode.Import);
        Assert.Equal(pages, doc.PageCount);
        foreach (var page in doc.Pages)
        {
            // A4: 210 × 297 mm, cioè 595,3 × 841,9 punti tipografici.
            Assert.InRange(page.Width.Point, 594, 597);
            Assert.InRange(page.Height.Point, 840, 844);
        }
    }

    [Theory]
    // NAPS2 scrive i grigi come un JPEG a colori (la sua libreria PDF non ha i grigi): conta che il
    // bianco e nero sia a 1 bit, come lo vuole la lettura del testo e come pesa meno.
    [InlineData(ColorMode.Color, "/DCTDecode", "/BitsPerComponent 1")]
    [InlineData(ColorMode.Gray, "/DCTDecode", "/BitsPerComponent 1")]
    [InlineData(ColorMode.BlackWhite, "/BitsPerComponent 1", "/DCTDecode")]
    public async Task I_colori_scelti_arrivano_nel_PDF(ColorMode color, string present, string absent)
    {
        var text = Encoding.Latin1.GetString((await Scan(Service(), SimulatedBackend.FlatbedId, Source.Flatbed, color)).Pdf);
        Assert.Contains(present, text);
        Assert.DoesNotContain(absent, text);
    }

    [Fact]
    public async Task La_risoluzione_cambia_la_grandezza_delle_immagini()
    {
        var low = await Scan(Service(), SimulatedBackend.FlatbedId, Source.Flatbed, ColorMode.Gray, 150);
        var high = await Scan(Service(), SimulatedBackend.FlatbedId, Source.Flatbed, ColorMode.Gray, 300);
        Assert.Contains("/Width 1240", Encoding.Latin1.GetString(low.Pdf));
        Assert.Contains("/Width 2480", Encoding.Latin1.GetString(high.Pdf));
    }

    [Fact]
    public async Task Lo_scanner_senza_alimentatore_lo_dice()
    {
        var e = await Assert.ThrowsAsync<ScanError>(() => Scan(Service(), SimulatedBackend.FlatbedId, Source.Feeder));
        Assert.Equal("scelta", e.Code);
        Assert.Equal("Questo scanner non ha l'alimentatore.", e.Message);
    }

    [Theory]
    [InlineData(100)]
    [InlineData(1200)]
    public async Task Solo_le_risoluzioni_offerte(int dpi)
    {
        var e = await Assert.ThrowsAsync<ScanError>(() => Scan(Service(), SimulatedBackend.FlatbedId, Source.Flatbed, ColorMode.Color, dpi));
        Assert.Equal("scelta", e.Code);
    }

    [Fact]
    public async Task L_alimentatore_vuoto_ha_il_suo_messaggio()
    {
        var e = await Assert.ThrowsAsync<ScanError>(() => Scan(Service(0), SimulatedBackend.FeederId, Source.Feeder));
        Assert.Equal("carta", e.Code);
        Assert.Equal("Nell'alimentatore non ci sono fogli.", e.Message);
    }

    [Fact]
    public async Task Uno_scanner_che_non_c_e_piu()
    {
        var e = await Assert.ThrowsAsync<ScanError>(() => Scan(Service(), "sconosciuto", Source.Flatbed));
        Assert.Equal("scanner", e.Code);
    }

    [Fact]
    public async Task Una_scansione_alla_volta()
    {
        var gate = new TaskCompletionSource();
        var service = new ScanService(new Waiting(new SimulatedBackend(), gate.Task));
        await service.ListAsync(CancellationToken.None);
        var settings = new ScanSettings(SimulatedBackend.FlatbedId, Source.Flatbed, ColorMode.Gray, 150);
        var first = service.ScanAsync(settings, CancellationToken.None);
        var e = await Assert.ThrowsAsync<ScanError>(() => service.ScanAsync(settings, CancellationToken.None));
        Assert.Equal("occupato", e.Code);
        gate.SetResult();
        Assert.Equal(1, (await first).Pages);
        Assert.Equal(1, (await service.ScanAsync(settings, CancellationToken.None)).Pages);
    }

    [Fact]
    public async Task Una_scansione_interrotta_si_ferma()
    {
        var service = Service();
        await service.ListAsync(CancellationToken.None);
        using var cts = new CancellationTokenSource();
        cts.Cancel();
        await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
            service.ScanAsync(new ScanSettings(SimulatedBackend.FeederId, Source.Feeder, ColorMode.Color, 150), cts.Token));
    }

    [Fact]
    public void Senza_capacita_si_offre_tutto()
    {
        var caps = Naps2Backend.MapCaps(null);
        Assert.False(caps.Known);
        Assert.Equal(Choices.Sources, caps.Sources);
        Assert.Equal(Choices.Dpi, caps.Dpi);
    }

    [Fact]
    public void Le_capacita_di_NAPS2_si_riducono_alle_scelte_del_programma()
    {
        var caps = Naps2Backend.MapCaps(new ScanCaps
        {
            PaperSourceCaps = new PaperSourceCaps { SupportsFlatbed = true },
            FlatbedCaps = new PerSourceCaps
            {
                DpiCaps = new DpiCaps { Values = [75, 100, 300, 1200] },
                BitDepthCaps = new BitDepthCaps { SupportsGrayscale = true },
            },
        });
        Assert.True(caps.Known);
        Assert.Equal([Source.Flatbed], caps.Sources);
        Assert.Equal([ColorMode.Gray], caps.Colors);
        Assert.Equal([300], caps.Dpi);
    }

    [Fact]
    public void Gli_errori_dei_driver_in_parole_semplici()
    {
        Assert.Equal("inceppato", ScanService.Translate(new NAPS2.Scan.Exceptions.DevicePaperJamException()).Code);
        Assert.Equal("spento", ScanService.Translate(new NAPS2.Scan.Exceptions.DeviceOfflineException()).Code);
        Assert.Equal("occupato", ScanService.Translate(new NAPS2.Scan.Exceptions.DeviceBusyException()).Code);
        Assert.Equal("errore", ScanService.Translate(new IOException("x")).Code);
    }

    /// <summary>Uno scanner che aspetta un segnale prima di scansionare.</summary>
    private sealed class Waiting(IScanBackend inner, Task gate) : IScanBackend
    {
        public string Kind => inner.Kind;
        public Task<IReadOnlyList<DeviceInfo>> ListAsync(CancellationToken ct) => inner.ListAsync(ct);
        public Task<DeviceCaps> CapsAsync(DeviceInfo device, CancellationToken ct) => inner.CapsAsync(device, ct);
        public async Task<ScanResult> ScanAsync(DeviceInfo device, ScanSettings settings, CancellationToken ct)
        {
            await gate;
            return await inner.ScanAsync(device, settings, ct);
        }
    }
}
