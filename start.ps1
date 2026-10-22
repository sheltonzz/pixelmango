$ErrorActionPreference = 'Continue'
Set-Location -LiteralPath $PSScriptRoot
$utf8 = New-Object System.Text.UTF8Encoding($false)
[Console]::InputEncoding = $utf8
[Console]::OutputEncoding = $utf8
$OutputEncoding = $utf8
if (-not $env:PORT) { $env:PORT = '3001' }
# Use a separate file so old UTF-16 or already garbled logs are not mixed in.
$logPath = Join-Path $PSScriptRoot 'server-utf8.log'
Write-Host "Log: $logPath"
& node server/server.js 2>&1 | ForEach-Object {
    $line = $_.ToString()
    Write-Host $line
    [System.IO.File]::AppendAllText($logPath, $line + [Environment]::NewLine, $utf8)
}
exit $LASTEXITCODE
