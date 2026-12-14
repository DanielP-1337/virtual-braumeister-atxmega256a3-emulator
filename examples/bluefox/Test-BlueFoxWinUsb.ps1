# Checks the actual Windows USB stack. The Node --self-test works separately.
[CmdletBinding()]
param([switch]$CheckOnly)
$ErrorActionPreference = 'Stop'
if (-not ('BlueFoxLab.WindowsUsb' -as [type])) {
    Add-Type -Path (Join-Path $PSScriptRoot 'WindowsUsb.cs')
}
$present = [BlueFoxLab.WindowsUsb]::LabPresent()
if ($CheckOnly) {
    [PSCustomObject]@{ WinUsbInterfacePresent = $present; Profile = 'XBF1' }
    return
}
if (-not $present) { throw 'XBF1 fehlt. Zuerst das Testprofil per USB/IP einbinden. Siehe USB.de.md.' }
$image = [BlueFoxLab.WindowsUsb]::ReadLabFrame()
$sum = 0
for ($y = 108; $y -lt 132; $y++) {
    for ($x = 148; $x -lt 172; $x++) { $sum += $image[$y * 320 + $x] }
}
$mean = [Math]::Round($sum / 576)
if ($mean -ne 25) { throw "Unerwarteter Grauwert $mean" }
[PSCustomObject]@{ WinUsbInterfacePresent = $true; Bytes = $image.Length; Mean = $mean; PD0 = 1 }
