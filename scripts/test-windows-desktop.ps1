param(
    [string]$BundlePath = 'target/release/bundle/nsis'
)

$ErrorActionPreference = 'Stop'
$setup = @(Get-ChildItem -LiteralPath $BundlePath -Filter '*-setup.exe' -File)
if ($setup.Count -ne 1 -or !$setup[0].Name.Contains("_${env:STUDIO_VERSION}_")) {
    throw "Expected exactly one installer for $env:STUDIO_VERSION"
}
$checksum = (Get-Content -LiteralPath (Join-Path $BundlePath 'SHA256SUMS.txt') -Raw).TrimEnd()
if ($checksum -notmatch '^([0-9a-f]{64})  ([^\r\n]+)
if ($version -notin @($env:STUDIO_VERSION, "$env:STUDIO_VERSION.0")) {
    throw "Installer ProductVersion '$version' does not match $env:STUDIO_VERSION"
}
$root = Join-Path $env:RUNNER_TEMP 'studio-app'
$work = Join-Path $env:RUNNER_TEMP 'Mémoire de test'
New-Item -ItemType Directory -Path $work -Force | Out-Null
$process = Start-Process -FilePath $setup[0].FullName -ArgumentList "/S /D=$root" -PassThru
if (!$process.WaitForExit(180000)) { $process.Kill(); throw 'Installer timed out' }
if ($process.ExitCode -ne 0) { throw "NSIS failed: $($process.ExitCode)" }
foreach ($item in 'latexed-app.exe','engines/tectonic.exe','engines/fonts/lmroman10-regular.otf','engines/cache-tex/manifests') {
    if (!(Test-Path -LiteralPath (Join-Path $root $item))) { throw "Not installed: $item" }
}
$engine = Join-Path $root 'engines/tectonic.exe'
$engineChecksums = @(Get-Content -LiteralPath 'runtime/SHA256SUMS' | Where-Object {
    $_ -match '^[0-9a-f]{64}  runtime/tectonic\.exe
$env:TECTONIC_CACHE_DIR = Join-Path $work 'cache'
Copy-Item "$root/engines/cache-tex" $env:TECTONIC_CACHE_DIR -Recurse
$env:FONTCONFIG_FILE = Join-Path $work 'fonts.conf'
$env:FONTCONFIG_PATH = $work
$fontPath = [Security.SecurityElement]::Escape("$root/engines/fonts".Replace('\','/'))
$cachePath = [Security.SecurityElement]::Escape($work.Replace('\','/'))
"<fontconfig><dir>$fontPath</dir><cachedir>$cachePath</cachedir></fontconfig>" | Set-Content $env:FONTCONFIG_FILE -Encoding utf8NoBOM
Copy-Item studio/note.tex "$work/rapport final.tex"
Push-Location $work
try {
    New-Item -ItemType Directory -Path out -Force | Out-Null
    & $engine -X compile --untrusted --keep-logs --outdir out --synctex --only-cached './rapport final.tex'
    if ($LASTEXITCODE -ne 0 -or !(Test-Path 'out/rapport final.pdf')) { throw 'Offline compilation failed' }
} finally { Pop-Location }
