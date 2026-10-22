$ErrorActionPreference = 'Stop'
function Get-Sha256([string]$file) {
    $sha = [System.Security.Cryptography.SHA256]::Create()
    try { return [BitConverter]::ToString($sha.ComputeHash([System.IO.File]::ReadAllBytes($file))).Replace('-','') } finally { $sha.Dispose() }
}
$projectRoot = Split-Path -Parent $PSScriptRoot
$target = Join-Path $projectRoot 'tools/xhs/v2.5.5'
New-Item -ItemType Directory -Path $target -Force | Out-Null
$exe = Join-Path $target 'xiaohongshu-mcp-windows-amd64.exe'
$expected = 'CB55674F90C1649C875BE9C4CDE3AF193B02FC34FFC860C40C8D711E6CA53E27'
if ((Test-Path -LiteralPath $exe) -and (Get-Sha256 $exe) -eq $expected) {
    Write-Host 'XHS v2.5.5 already installed and verified.'
} else {
$download = Join-Path $target 'download.tmp'
& curl.exe -L --fail --connect-timeout 15 --max-time 240 -o $download 'https://github.com/xpzouying/xiaohongshu-mcp/releases/download/v2.5.5/xiaohongshu-mcp-windows-amd64.exe'
if ($LASTEXITCODE -ne 0) { throw 'Download failed. Please retry with a working GitHub connection.' }
if ((Get-Sha256 $download) -ne $expected) { throw 'XHS binary checksum mismatch; installation aborted.' }
Move-Item -LiteralPath $download -Destination $exe -Force
}
$browserArchive = Join-Path $target 'browser.zip'
$browserExpected = '5AE94143FA323167B7085242504E05DC8EEB6D96CA5FEB80C887ADE36F242B40'
$browserCache = Join-Path $target 'browser-cache/browser/148.0.7778.215'
if (-not (Test-Path -LiteralPath (Join-Path $browserCache '.verified'))) {
    if (-not (Test-Path -LiteralPath $browserArchive) -or (Get-Sha256 $browserArchive) -ne $browserExpected) {
        & curl.exe -L --fail --connect-timeout 15 --max-time 600 -o $browserArchive 'https://cdn.one-world.ai/browsers/148.0.7778.215/windows-x64.zip'
        if ($LASTEXITCODE -ne 0) { throw 'Browser download failed.' }
    }
    if ((Get-Sha256 $browserArchive) -ne $browserExpected) { throw 'Browser checksum mismatch.' }
    New-Item -ItemType Directory -Path $browserCache -Force | Out-Null
    Add-Type -AssemblyName System.IO.Compression.FileSystem
    [System.IO.Compression.ZipFile]::ExtractToDirectory($browserArchive, $browserCache)
    [System.IO.File]::WriteAllText((Join-Path $browserCache '.verified'), $browserExpected)
}
Write-Host 'XHS v2.5.5 installed. Start the website with npm run start:native.'
