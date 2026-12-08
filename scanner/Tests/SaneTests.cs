using System.Runtime.InteropServices;
using System.Text;
using Scanner.Core;
using Xunit;

namespace Scanner.Tests;

/// <summary>
/// Gli scanner veri passano da NAPS2. Su Linux si prova questa strada con lo scanner di prova di
/// SANE (il pacchetto libsane1), configurato dalla cartella «sane» delle prove: niente apparecchi.
/// Sulle prove su GitHub per Windows e macOS queste prove si escludono (filtro «Richiede!=SANE»).
/// </summary>
[Trait("Richiede", "SANE")]
public class SaneTests
{
    private static readonly Lazy<Naps2Backend> Backend = new(() =>
    {
        Assert.True(OperatingSystem.IsLinux(), "Lo scanner di prova di SANE si usa su Linux");
        // SANE legge l'ambiente del processo con getenv: Environment.SetEnvironmentVariable non basta.
        setenv("SANE_CONFIG_DIR", Path.Combine(AppContext.BaseDirectory, "sane"), 1);
        return new Naps2Backend();
    });

    [DllImport("libc")]
    private static extern int setenv(string name, string value, int overwrite);

    private static async Task<(ScanService Service, DeviceInfo Device)> First()
    {
        var service = new ScanService(Backend.Value);
        var list = await service.ListAsync(CancellationToken.None);
        return (service, list.First());
    }

    [Fact]
    public async Task NAPS2_trova_i_due_scanner_di_prova()
    {
        var list = await new ScanService(Backend.Value).ListAsync(CancellationToken.None);
        var sane = list.Where(d => d.Driver == "SANE").ToList();
        Assert.Equal(2, sane.Count);
        Assert.All(sane, d => Assert.Contains("frontend-tester", d.Name));
        Assert.Equal(2, sane.Select(d => d.Id).Distinct().Count());
    }

    [Fact]
    public async Task Le_capacita_vengono_dallo_scanner()
    {
        var (service, device) = await First();
        var caps = await service.CapsAsync(device.Id, CancellationToken.None);
        Assert.True(caps.Known);
        Assert.Equal([Source.Flatbed, Source.Feeder], caps.Sources);
        Assert.Contains(ColorMode.Color, caps.Colors);
        Assert.Contains(ColorMode.Gray, caps.Colors);
        Assert.Equal(Choices.Dpi, caps.Dpi);
    }

    [Fact]
    public async Task Quello_che_lo_scanner_non_fa_si_rifiuta_prima()
    {
        var (service, device) = await First();
        var e = await Assert.ThrowsAsync<ScanError>(() => service.ScanAsync(new ScanSettings(device.Id, Source.Duplex, ColorMode.Gray, 150), CancellationToken.None));
        Assert.Equal("Questo scanner non scansiona fronte e retro.", e.Message);
    }

    [Fact]
    public async Task Dal_vetro_una_pagina_a_colori()
    {
        var (service, device) = await First();
        var result = await service.ScanAsync(new ScanSettings(device.Id, Source.Flatbed, ColorMode.Color, 150), CancellationToken.None);
        Assert.Equal(1, result.Pages);
        var text = Encoding.Latin1.GetString(result.Pdf);
        Assert.StartsWith("%PDF-", text);
        Assert.Contains("/DCTDecode", text);
    }

    [Fact]
    public async Task Dall_alimentatore_tutti_i_fogli()
    {
        var (service, device) = await First();
        var result = await service.ScanAsync(new ScanSettings(device.Id, Source.Feeder, ColorMode.Gray, 150), CancellationToken.None);
        // Lo scanner di prova di SANE ha dieci fogli nell'alimentatore.
        Assert.Equal(10, result.Pages);
    }
}
