$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$source = Join-Path $root 'browser-extension'
$targetDir = Join-Path $root 'public\downloads'
$target = Join-Path $targetDir 'pixel-mango-browser-extension.zip'
New-Item -ItemType Directory -Force -Path $targetDir | Out-Null
if (Test-Path -LiteralPath $target) { Remove-Item -LiteralPath $target -Force }
Compress-Archive -Path (Join-Path $source '*') -DestinationPath $target -CompressionLevel Optimal
Write-Output $target
