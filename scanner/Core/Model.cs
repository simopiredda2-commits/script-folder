namespace Scanner.Core;

/// <summary>Da dove prende i fogli lo scanner.</summary>
public enum Source
{
    /// <summary>Il vetro: un foglio alla volta.</summary>
    Flatbed,
    /// <summary>L'alimentatore, un lato.</summary>
    Feeder,
    /// <summary>L'alimentatore, fronte e retro.</summary>
    Duplex,
}

/// <summary>I colori della scansione.</summary>
public enum ColorMode
{
    Color,
    Gray,
    BlackWhite,
}

/// <summary>Uno scanner visto dal programma. L'identificativo vale finché il programma resta aperto.</summary>
public sealed record DeviceInfo(string Id, string Name, string Driver);

/// <summary>Che cosa sa fare uno scanner, tra le scelte che il programma offre.</summary>
public sealed record DeviceCaps(IReadOnlyList<Source> Sources, IReadOnlyList<ColorMode> Colors, IReadOnlyList<int> Dpi, bool Known);

/// <summary>Una richiesta di scansione.</summary>
public sealed record ScanSettings(string DeviceId, Source Source, ColorMode Color, int Dpi);

/// <summary>Le pagine scansionate, in un PDF.</summary>
public sealed record ScanResult(byte[] Pdf, int Pages);

/// <summary>Un errore da mostrare a chi usa il programma: un codice stabile e un messaggio in italiano.</summary>
public sealed class ScanError(string code, string message, Exception? inner = null) : Exception(message, inner)
{
    public string Code { get; } = code;
}

/// <summary>Il modo in cui il programma parla con gli scanner: quelli veri (NAPS2) o quello simulato.</summary>
public interface IScanBackend
{
    /// <summary>Il nome che compare nella pagina: per esempio «simulato».</summary>
    string Kind { get; }

    Task<IReadOnlyList<DeviceInfo>> ListAsync(CancellationToken ct);

    Task<DeviceCaps> CapsAsync(DeviceInfo device, CancellationToken ct);

    /// <summary>Scansiona e restituisce il PDF. Le immagini restano in memoria.</summary>
    Task<ScanResult> ScanAsync(DeviceInfo device, ScanSettings settings, CancellationToken ct);
}

/// <summary>Le scelte che il programma offre, uguali per ogni scanner.</summary>
public static class Choices
{
    public static readonly IReadOnlyList<Source> Sources = [Source.Flatbed, Source.Feeder, Source.Duplex];
    public static readonly IReadOnlyList<ColorMode> Colors = [ColorMode.Color, ColorMode.Gray, ColorMode.BlackWhite];
    /// <summary>Risoluzioni in punti per pollice; 300 è quella per difetto, adatta alla lettura del testo.</summary>
    public static readonly IReadOnlyList<int> Dpi = [150, 200, 300, 600];
    public const int DefaultDpi = 300;
}

/// <summary>
/// I nomi delle scelte nella pagina del programma e nel nostro servizio, gli stessi della cartella
/// (D433): una prova del servizio li confronta con i suoi.
/// </summary>
public static class Names
{
    public static readonly IReadOnlyDictionary<string, Source> Sides = new Dictionary<string, Source>
    {
        ["vetro"] = Source.Flatbed,
        ["alimentatore"] = Source.Feeder,
        ["fronte-retro"] = Source.Duplex,
    };

    public static readonly IReadOnlyDictionary<string, ColorMode> Colors = new Dictionary<string, ColorMode>
    {
        ["colori"] = ColorMode.Color,
        ["grigi"] = ColorMode.Gray,
        ["bianco-e-nero"] = ColorMode.BlackWhite,
    };

    public static string Side(Source s) => Sides.First(p => p.Value == s).Key;

    public static string Color(ColorMode c) => Colors.First(p => p.Value == c).Key;
}
