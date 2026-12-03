# Capture the ESP32-C3 reader's verified Intel HEX stream. Close the serial monitor first.
[CmdletBinding()]
param(
    [string] $Port = 'COM5',
    [string] $OutputFile = (Join-Path $PSScriptRoot '..\private\braumeister-eeprom.hex')
)

$ErrorActionPreference = 'Stop'
$path = $ExecutionContext.SessionState.Path.GetUnresolvedProviderPathFromPSPath($OutputFile)
if ([IO.File]::Exists($path)) { throw "Datei existiert bereits: $path" }

$serial = [IO.Ports.SerialPort]::new($Port, 115200)
$serial.DtrEnable = $true
$serial.ReadTimeout = 5000
$serial.WriteTimeout = 2000
$lines = [Collections.Generic.List[string]]::new()
try {
    $serial.Open()
    Start-Sleep -Milliseconds 1200
    $serial.DiscardInBuffer()
    $serial.WriteLine('READ')
    $haveId = $false
    $ready = $false
    $deadline = [DateTime]::UtcNow.AddSeconds(10)
    while ([DateTime]::UtcNow -lt $deadline) {
        $line = $serial.ReadLine().TrimEnd([char]13)
        if ($line.StartsWith('FEHLER')) { throw $line }
        if ($line.StartsWith('SIG ')) {
            if ($line -cne 'SIG 1E 98 42') { throw "Unerwartete Kennung: $line" }
            $haveId = $true
        }
        if ($line -ceq 'OK 4096 Bytes, zweimal gelesen') { $ready = $haveId; break }
    }
    if (!$ready) { throw 'Bestaetigte Chipkennung und EEPROM-Lesebestaetigung fehlen.' }

    for ($offset = 0; $offset -lt 4096; $offset += 16) {
        $line = $serial.ReadLine().TrimEnd([char]13)
        $prefix = ':10{0:X4}00' -f $offset
        if (!$line.StartsWith($prefix) -or $line -cnotmatch '^:[0-9A-F]{42}$') {
            throw ('Ungueltiger Intel-HEX-Datensatz bei Offset 0x{0:X4}' -f $offset)
        }
        $sum = 0
        for ($i = 1; $i -lt $line.Length; $i += 2) {
            $sum += [Convert]::ToByte($line.Substring($i, 2), 16)
        }
        if (($sum -band 255) -ne 0) { throw ('Pruefsummenfehler bei Offset 0x{0:X4}' -f $offset) }
        $lines.Add($line)
    }
    $end = $serial.ReadLine().TrimEnd([char]13)
    if ($end -cne ':00000001FF') { throw 'Intel-HEX-Endemarkierung fehlt.' }
    $lines.Add($end)
} finally {
    $serial.Dispose()
}

$directory = [IO.Path]::GetDirectoryName($path)
[IO.Directory]::CreateDirectory($directory) | Out-Null
$temporary = Join-Path $directory ([IO.Path]::GetRandomFileName())
try {
    [IO.File]::WriteAllLines($temporary, $lines.ToArray(), [Text.Encoding]::ASCII)
    [IO.File]::Move($temporary, $path)
} finally {
    if ([IO.File]::Exists($temporary)) { [IO.File]::Delete($temporary) }
}
Write-Output "4096 gepruefte EEPROM-Bytes gespeichert in $path"
