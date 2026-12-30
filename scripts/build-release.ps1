param(
    [switch]$SelfContained
)

$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$ExtDir = Join-Path $Root 'extension'
$AppProj = Join-Path $Root 'app\TabThumbSwitcher.csproj'
$IssPath = Join-Path $Root 'installer\TabThumbSwitcher.iss'
$ReleaseDir = Join-Path $Root 'release'
$PortableDir = Join-Path $ReleaseDir 'windows-portable'

# 1. Read version from manifest.json & validate JSON/JS
$ManifestPath = Join-Path $ExtDir 'manifest.json'
$Manifest = Get-Content -Path $ManifestPath -Raw -Encoding UTF8 | ConvertFrom-Json
$Version = $Manifest.version
if ([string]::IsNullOrWhiteSpace($Version)) {
    throw 'manifest.json is missing version'
}
Write-Host ("=== Building TabThumb Switcher v" + $Version + " ===") -ForegroundColor Cyan

# Validate locale JSON files & Store length limits (name <= 45, description <= 132)
Get-ChildItem -Path (Join-Path $ExtDir '_locales') -Recurse -Filter 'messages.json' | ForEach-Object {
    $loc = Get-Content -Path $_.FullName -Raw -Encoding UTF8 | ConvertFrom-Json
    if ($loc.extName.message.Length -gt 45) { throw ("extName > 45 chars in " + $_.FullName) }
    if ($loc.extDescription.message.Length -gt 132) { throw ("extDescription > 132 chars in " + $_.FullName) }
}
Write-Host '[OK] manifest.json & _locales JSON valid (within Store length limits)'

# Validate JS syntax if Node.js is installed
if (Get-Command node -ErrorAction SilentlyContinue) {
    & node --check (Join-Path $ExtDir 'background.js')
    if ($LASTEXITCODE -ne 0) { throw 'background.js syntax error' }
    & node --check (Join-Path $ExtDir 'popup.js')
    if ($LASTEXITCODE -ne 0) { throw 'popup.js syntax error' }
    Write-Host '[OK] Extension JS syntax valid'
}

# Prepare release directory
if (-not (Test-Path $ReleaseDir)) {
    New-Item -ItemType Directory -Path $ReleaseDir | Out-Null
}

# Helper: create POSIX-compliant forward-slash ZIP (required by Chrome Web Store & Edge Add-ons)
Add-Type -AssemblyName System.IO.Compression
Add-Type -AssemblyName System.IO.Compression.FileSystem
function New-CleanZip {
    param([string]$SourceFolder, [string]$DestZipPath)
    if (Test-Path $DestZipPath) { Remove-Item $DestZipPath -Force }
    $zip = [System.IO.Compression.ZipFile]::Open($DestZipPath, [System.IO.Compression.ZipArchiveMode]::Create)
    try {
        $baseLen = $SourceFolder.TrimEnd('\').Length + 1
        Get-ChildItem -Path $SourceFolder -Recurse -File | ForEach-Object {
            $rel = $_.FullName.Substring($baseLen).Replace('\', '/')
            $entry = [System.IO.Compression.ZipFileExtensions]::CreateEntryFromFile(
                $zip, $_.FullName, $rel, [System.IO.Compression.CompressionLevel]::Optimal
            )
            if ($rel.EndsWith('.sh')) {
                $entry.ExternalAttributes = [System.BitConverter]::ToInt32([byte[]](0x00, 0x00, 0xED, 0x81), 0) # -rwxr-xr-x
            }
        }
    } finally {
        $zip.Dispose()
    }
}

# 2. Package Extension ZIP for Edge Add-ons & Chrome Web Store
$ExtZip = Join-Path $ReleaseDir ("TabThumbSwitcher-extension-v" + $Version + ".zip")
New-CleanZip -SourceFolder $ExtDir -DestZipPath $ExtZip
Write-Host ("[OK] Extension Store ZIP: " + $ExtZip) -ForegroundColor Green

# 2b. Package Linux (GNOME) Companion ZIP
$LinuxDir = Join-Path $Root 'linux-gnome'
if (Test-Path $LinuxDir) {
    $LinuxZip = Join-Path $ReleaseDir ("TabThumbSwitcher-linux-gnome-v" + $Version + ".zip")
    New-CleanZip -SourceFolder $LinuxDir -DestZipPath $LinuxZip
    Write-Host ("[OK] Linux GNOME Companion ZIP: " + $LinuxZip) -ForegroundColor Green
}

# 3. Publish Windows App (Portable + Installer input)
if (Test-Path $PortableDir) { Remove-Item $PortableDir -Recurse -Force }
$pubArgs = @(
    'publish', $AppProj,
    '-c', 'Release',
    '-p:DebugType=none',
    '-p:DebugSymbols=false',
    ("-p:Version=" + $Version),
    '-o', $PortableDir
)
if ($SelfContained) {
    Write-Host 'Publishing self-contained win-x64 build (includes .NET runtime)...'
    $pubArgs += @('-r', 'win-x64', '--self-contained', 'true', '-p:PublishSingleFile=true', '-p:IncludeNativeLibrariesForSelfExtract=true')
} else {
    Write-Host 'Publishing framework-dependent build (requires .NET 10 Desktop Runtime)...'
}

& dotnet @pubArgs
if ($LASTEXITCODE -ne 0) { throw 'dotnet publish failed' }

$PortableZipName = if ($SelfContained) { "TabThumbSwitcher-windows-standalone-v" + $Version + ".zip" } else { "TabThumbSwitcher-windows-portable-v" + $Version + ".zip" }
$PortableZip = Join-Path $ReleaseDir $PortableZipName
New-CleanZip -SourceFolder $PortableDir -DestZipPath $PortableZip
Write-Host ("[OK] Windows Portable ZIP: " + $PortableZip) -ForegroundColor Green

# 4. Build Windows Setup Installer via Inno Setup 6 (if installed)
$isccCandidates = @(
    'C:\Program Files (x86)\Inno Setup 6\ISCC.exe',
    'C:\Program Files\Inno Setup 6\ISCC.exe',
    (Join-Path $env:LOCALAPPDATA 'Programs\Inno Setup 6\ISCC.exe')
)
$iscc = $isccCandidates | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) {
    $cmd = Get-Command iscc -ErrorAction SilentlyContinue
    if ($cmd) { $iscc = $cmd.Source }
}

if ($iscc) {
    Write-Host ("Compiling Inno Setup installer via " + $iscc + "...")
    & $iscc ("/DAppVersion=" + $Version) $IssPath
    if ($LASTEXITCODE -ne 0) { throw 'Inno Setup compilation failed' }
    Write-Host ("[OK] Windows Installer: " + (Join-Path $ReleaseDir ("TabThumbSwitcher-Setup-v" + $Version + ".exe"))) -ForegroundColor Green
} else {
    Write-Host '[INFO] Inno Setup 6 not found. To build Setup .exe, install via: winget install JRSoftware.InnoSetup' -ForegroundColor Yellow
}

Write-Host "`nRelease artifacts ready in release/:" -ForegroundColor Cyan
Get-ChildItem -Path $ReleaseDir -File | Select-Object Name, @{Name='SizeKB';Expression={[math]::Round($_.Length / 1KB, 1)}} | Format-Table -AutoSize
