$ErrorActionPreference = 'Stop'
$projectRoot = Split-Path -Parent $PSScriptRoot
$buildRoot = Join-Path $projectRoot 'tools/xhs/build'
$sourceRoot = Join-Path $buildRoot 'source'
$go = Join-Path $buildRoot 'go/bin/go.exe'
if (-not (Test-Path -LiteralPath $go)) { throw 'Install verified Go 1.24.13 in tools/xhs/build/go first. See docs/xiaohongshu-publishing.md.' }
if (-not (Test-Path -LiteralPath $sourceRoot)) {
    & git clone --depth 1 --branch v2.5.5 --filter=blob:none --sparse https://github.com/xpzouying/xiaohongshu-mcp.git $sourceRoot
    if ($LASTEXITCODE -ne 0) { throw 'Source download failed' }
}
$commit = & git -C $sourceRoot rev-parse HEAD
if ($commit.Trim() -ne 'a5c8f7799980ba1fdd501999843eb2d17e4c9a9f') { throw 'Unexpected upstream commit' }
& git -C $sourceRoot sparse-checkout set browser configs cookies errors pkg xiaohongshu humanize
if ($LASTEXITCODE -ne 0) { throw 'Source checkout failed' }
$env:GOPATH = Join-Path $buildRoot 'gopath'
$env:GOCACHE = Join-Path $buildRoot 'gocache'
if (-not $env:GOPROXY) { $env:GOPROXY = 'https://goproxy.cn,direct' }
& $go -C $sourceRoot mod vendor
if ($LASTEXITCODE -ne 0) { throw 'Dependency verification failed' }
$dependency = Join-Path $sourceRoot 'vendor/github.com/xpzouying/headless_browser/headless_browser.go'
$code = [System.IO.File]::ReadAllText($dependency)
$needle = 'url := l.MustLaunch()'
if (-not $code.Contains($needle)) { throw 'Upstream launcher changed; review compatibility patch' }
$code = $code.Replace($needle, "// Pixel Mango: direct launch on Windows; Browser.Close still closes Chromium.`n`tif runtime.GOOS == `"windows`" { l.Leakless(false) }`n`t" + $needle)
[System.IO.File]::WriteAllText($dependency, $code, (New-Object System.Text.UTF8Encoding($false)))
$output = Join-Path $projectRoot 'tools/xhs/v2.5.5/xiaohongshu-mcp-windows-direct.exe'
& $go -C $sourceRoot build -mod=vendor -trimpath -ldflags '-X main.version=v2.5.5-pixelmango-direct' -o $output .
if ($LASTEXITCODE -ne 0) { throw 'Build failed' }
Write-Host "Built $output"
