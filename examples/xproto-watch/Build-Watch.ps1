# Rebuild the shipped flash and EEPROM from the accompanying upstream archive.
param(
    [string]$SourceDirectory,
    [string]$ToolchainBin = "${env:ProgramFiles(x86)}\Atmel\Studio\7.0\toolchain\avr8\avr8-gnu-toolchain\bin",
    [string]$OutputDirectory = (Join-Path $PWD 'private/watch-build')
)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $OutputDirectory | Out-Null
$OutputDirectory = (Resolve-Path $OutputDirectory).Path
if (!$SourceDirectory) {
    Expand-Archive -LiteralPath (Join-Path $PSScriptRoot 'source.zip') -DestinationPath $OutputDirectory -Force
    $SourceDirectory = Join-Path $OutputDirectory 'Xproto-Watch-Firmware'
}
$project = [xml](Get-Content (Join-Path $SourceDirectory 'Xprotokey.cproj') -Raw)
$units = $project.Project.ItemGroup.Compile.Include |
    Where-Object { $_ -match '\.(S|c)$' } |
    ForEach-Object { Join-Path $SourceDirectory $_ }
$elf = Join-Path $OutputDirectory 'watch.elf'
& (Join-Path $ToolchainBin 'avr-gcc.exe') -mmcu=atxmega256a3u -DF_CPU=32000000UL -Os -g -funsigned-char -funsigned-bitfields -fpack-struct -fshort-enums -fno-tree-dominator-opts -iquote (Join-Path $SourceDirectory 'Source') '-Wl,--section-start=.progmem_far=0x8000' @units -lm -o $elf
if ($LASTEXITCODE) { throw 'AVR compile or link failed' }
$objcopy = Join-Path $ToolchainBin 'avr-objcopy.exe'
& $objcopy -j .text -j .data -j .progmem_far -O ihex $elf (Join-Path $OutputDirectory 'watch.hex')
if ($LASTEXITCODE) { throw 'Flash export failed' }
& $objcopy -j .eeprom --change-section-lma .eeprom=0 -O ihex $elf (Join-Path $OutputDirectory 'watch.eep')
if ($LASTEXITCODE) { throw 'EEPROM export failed' }
