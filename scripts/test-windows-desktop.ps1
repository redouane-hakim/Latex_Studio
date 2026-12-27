param(
    [string]$BundlePath = 'target/release/bundle/nsis'
)

$ErrorActionPreference = 'Stop'
$setup = @(Get-ChildItem -LiteralPath $BundlePath -Filter '*-setup.exe' -File)
if ($setup.Count -ne 1 -or !$setup[0].Name.Contains("_${env:STUDIO_VERSION}_")) {
    throw "Expected exactly one installer for $env:STUDIO_VERSION"
}
$manifest = (Get-Content -LiteralPath (Join-Path $BundlePath 'SHA256SUMS.txt') -Raw).TrimEnd()
$installerHash = (Get-FileHash -LiteralPath $setup[0].FullName -Algorithm SHA256).Hash.ToLowerInvariant()
if ($manifest -cne "$installerHash  $($setup[0].Name)") {
    throw 'Installer checksum mismatch'
}
$version = $setup[0].VersionInfo.ProductVersion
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
    $_ -match '^[0-9a-f]{64}  runtime/tectonic\.exe$'
})
if ($engineChecksums.Count -ne 1) { throw 'Expected exactly one pinned Tectonic checksum' }
if ((Get-FileHash -LiteralPath $engine -Algorithm SHA256).Hash -ne $engineChecksums[0].Substring(0, 64)) {
    throw 'Wrong engine installed'
}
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
    # Verify that the *installed* cache, not the source checkout, includes all P0 workshop packages.
    @'
\documentclass{article}
\usepackage{array,tabularx,booktabs,multirow,makecell,tikz}
\usetikzlibrary{shapes.geometric,arrows.meta}
\begin{document}
\noindent\begin{tabularx}{\linewidth}{Xr}
\toprule
\makecell[l]{Method\\group} & Value \\
\midrule
\multirow{2}{*}{One} & 1 \\
 & 2 \\
\bottomrule
\end{tabularx}
\begin{center}
\begin{tikzpicture}
\node[diamond,draw] (a) {A};
\node[rectangle,draw] (b) at (2,0) {B};
\draw[-{Stealth}] (a.east) -- node[above]{Flow} (b.west);
\end{tikzpicture}
\end{center}
\end{document}
'@ | Set-Content -LiteralPath 'atelier.tex' -Encoding utf8NoBOM
    & $engine -X compile --untrusted --only-cached --keep-logs --outdir out './atelier.tex'
    if ($LASTEXITCODE -ne 0 -or !(Test-Path 'out/atelier.pdf')) { throw 'Offline workshop package compilation failed' }
} finally { Pop-Location }
