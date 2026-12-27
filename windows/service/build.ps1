# Build against the same upstream source as the bundled Windows core.
param([string]$Source, [string]$Version = 'v1.19.35')
$ErrorActionPreference = 'Stop'
$root = (Resolve-Path "$PSScriptRoot/../..").Path
if (!$Source) { $Source = "$root/core-build/src/github.com/metacubex/mihomo@$Version" }
$src = (Resolve-Path $Source).Path
$overlay = Join-Path $root 'build/work/lite-overlay.json'
New-Item -ItemType Directory -Force "$root/build/work", "$root/core/win" | Out-Null
$entry = Join-Path $root 'build/work/lite-main.go'
$main = [IO.File]::ReadAllText((Join-Path $src 'main.go'))
if (!$main.Contains('func main() {')) { throw 'Unexpected upstream main.go' }
[IO.File]::WriteAllText($entry, $main.Replace('func main() {', "func main() {`n`trunLiteCommand()"))
$map = @{ Replace = @{
    "$src/main.go" = $entry
    "$src/zzz_lite_windows.go" = "$PSScriptRoot/clashlite_windows.go"
} }
[IO.File]::WriteAllText($overlay, ($map | ConvertTo-Json))
Push-Location $src
try {
    $env:CGO_ENABLED='0'
    go build -trimpath -buildvcs=false -overlay $overlay -tags with_gvisor -ldflags "-s -w -X github.com/metacubex/mihomo/constant.Version=$Version" -o "$root/core/win/mihomo.exe" .
    if ($LASTEXITCODE) { throw 'Windows core build failed' }
    & "$root/core/win/mihomo.exe" lite-check
    if ($LASTEXITCODE) { throw 'TUN config check failed' }
} finally { Pop-Location }
