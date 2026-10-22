$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$tunnelDir = Join-Path $projectRoot 'tools/payment-tunnel'
$tunnelExe = Join-Path $tunnelDir 'cloudflared.exe'
if (!(Test-Path -LiteralPath $tunnelExe)) { throw 'Missing tools/payment-tunnel/cloudflared.exe' }
$nodeExe = (Get-Command node).Source
$proxyScript = Join-Path $PSScriptRoot 'payment-callback-proxy.cjs'
$proxy = Start-Process -FilePath $nodeExe -ArgumentList ('"' + $proxyScript + '"') -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $tunnelDir 'proxy.log') -RedirectStandardError (Join-Path $tunnelDir 'proxy-error.log')
try {
  Start-Sleep -Seconds 1
  if ($proxy.HasExited) { throw 'Callback proxy failed to start; check proxy-error.log' }
  Write-Host 'Use the HTTPS URL printed below plus /api/pay/wechat/notify. Keep this terminal running.'
  & $tunnelExe tunnel --no-autoupdate --url http://127.0.0.1:3002 --protocol http2
} finally {
  if (!$proxy.HasExited) { Stop-Process -Id $proxy.Id }
}
