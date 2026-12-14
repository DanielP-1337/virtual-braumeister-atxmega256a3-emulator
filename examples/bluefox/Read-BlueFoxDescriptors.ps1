# Windows PowerShell 5.1 or PowerShell 7. Only read standard descriptors from
# the selected high-speed device. No SDK, recorder or filter driver required.
[CmdletBinding(DefaultParameterSetName='List')]
param(
    [Parameter(ParameterSetName='List')][switch]$List,
    [Parameter(ParameterSetName='Read')][switch]$DriverStatus,
    [Parameter(Mandatory, ParameterSetName='Read')][ValidatePattern('^[0-9a-fA-F]{4}$')][string]$VendorId,
    [Parameter(Mandatory, ParameterSetName='Read')][ValidatePattern('^[0-9a-fA-F]{4}$')][string]$ProductId
)
$ErrorActionPreference = 'Stop'
if ($PSCmdlet.ParameterSetName -eq 'List') {
    $candidates = @(Get-PnpDevice -PresentOnly | Where-Object {
        "$($_.FriendlyName) $($_.Manufacturer) $($_.Service)" -match 'bluefox|matrix vision|balluff' -and
        $_.InstanceId -match '^USB\\VID_([0-9A-F]{4})&PID_([0-9A-F]{4})\\'
    } | ForEach-Object {
        [PSCustomObject]@{ VendorId = $_.InstanceId.Substring(8, 4); ProductId = $_.InstanceId.Substring(17, 4); Name = $_.FriendlyName }
    })
    if (!$candidates.Count) { Write-Output 'Keine passende Kamera gefunden. VID und PID ggf. im Geraete-Manager ablesen.' }
    else { $candidates }
    return
}
$prefix = "USB\VID_$VendorId&PID_$ProductId\"
$devices = @(Get-PnpDevice -PresentOnly | Where-Object { $_.InstanceId.StartsWith($prefix, [StringComparison]::OrdinalIgnoreCase) })
if ($devices.Count -ne 1) {
    throw "Erwartet wird genau eine angeschlossene Kamera mit VID $VendorId und PID $ProductId. Gefunden: $($devices.Count)."
}
$instance = $devices[0].InstanceId
if ($DriverStatus) {
    # Read the PnP status even if no function driver is installed or started.
    # Never include the instance path (it can contain a serial number).
    $keys = 'Service', 'DriverInfPath', 'DriverProvider', 'DriverVersion', 'DevNodeStatus', 'ProblemCode'
    $properties = @{}
    $names = $keys | ForEach-Object { 'DEVPKEY_Device_' + $_ }
    Get-PnpDeviceProperty -InstanceId $instance -KeyName $names | ForEach-Object {
        $properties[$_.KeyName] = $_.Data
    }
    $flags = $properties.DEVPKEY_Device_DevNodeStatus
    [PSCustomObject]@{
        VendorId = $VendorId
        ProductId = $ProductId
        Status = $devices[0].Status
        Service = $properties.DEVPKEY_Device_Service
        Inf = $properties.DEVPKEY_Device_DriverInfPath
        Provider = $properties.DEVPKEY_Device_DriverProvider
        Version = $properties.DEVPKEY_Device_DriverVersion
        DriverLoaded = if ($null -ne $flags) { [bool]($flags -band 2) }
        Started = if ($null -ne $flags) { [bool]($flags -band 8) }
        ProblemCode = $properties.DEVPKEY_Device_ProblemCode
    }
    return
}
$parent = (Get-PnpDeviceProperty -InstanceId $instance -KeyName DEVPKEY_Device_Parent).Data
$locations = (Get-PnpDeviceProperty -InstanceId $instance -KeyName DEVPKEY_Device_LocationPaths).Data
$port = (Get-PnpDeviceProperty -InstanceId $instance -KeyName DEVPKEY_Device_Address).Data
foreach ($location in $locations) {
    if ($location -match '#USB\((\d+)\)$') { $port = [int]$Matches[1]; break }
}
if (-not ('BlueFoxLab.WindowsUsb' -as [type])) {
    Add-Type -Path (Join-Path $PSScriptRoot 'WindowsUsb.cs')
}
$bytes = [BlueFoxLab.WindowsUsb]::ReadProfile($parent, $port, [Convert]::ToUInt16($VendorId, 16), [Convert]::ToUInt16($ProductId, 16))
$profile = [ordered]@{
    format = 'bluefox-usb-hs-1'
    device = $bytes[0]
    configuration = $bytes[1]
}
if ($bytes[2]) { $profile.qualifier = $bytes[2] }
if ($bytes[3]) { $profile.otherSpeed = $bytes[3] }
$directory = [IO.Path]::GetFullPath((Join-Path $PSScriptRoot '../../private'))
[void][IO.Directory]::CreateDirectory($directory)
$file = Join-Path $directory ('bluefox-usb-' + [Guid]::NewGuid().ToString('N') + '.json')
$profile | ConvertTo-Json | Out-File -LiteralPath $file -Encoding ascii -NoClobber
Write-Output $file
