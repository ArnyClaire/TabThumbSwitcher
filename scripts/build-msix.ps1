$ErrorActionPreference = 'Stop'

$Root = Split-Path -Parent $PSScriptRoot
$AppProj = Join-Path $Root 'app\TabThumbSwitcher.csproj'
$ExtManifest = Join-Path $Root 'extension\manifest.json'
$MsixSrcDir = Join-Path $Root 'msix'
$ReleaseDir = Join-Path $Root 'release'
$StagingDir = Join-Path $ReleaseDir 'msix-staging'

$ManifestJson = Get-Content -Path $ExtManifest -Raw -Encoding UTF8 | ConvertFrom-Json
$BaseVersion = $ManifestJson.version
$MsixVersion = $BaseVersion + '.0'
Write-Host ("=== Building Microsoft Store MSIX v" + $MsixVersion + " (x64) ===") -ForegroundColor Cyan

# Locate Windows SDK tools (makeappx.exe & makepri.exe)
$KitBins = Get-ChildItem 'C:\Program Files (x86)\Windows Kits\10\bin' -Directory -ErrorAction SilentlyContinue |
    Where-Object { Test-Path (Join-Path $_.FullName 'x64\makeappx.exe') } |
    Sort-Object Name -Descending
if (-not $KitBins) {
    throw 'Windows 10/11 SDK (makeappx.exe) not found!'
}
$SdkX64 = Join-Path $KitBins[0].FullName 'x64'
$MakeAppx = Join-Path $SdkX64 'makeappx.exe'
$MakePri = Join-Path $SdkX64 'makepri.exe'
Write-Host ("[OK] Using Windows SDK tools: " + $SdkX64)

if (-not (Test-Path $ReleaseDir)) { New-Item -ItemType Directory -Path $ReleaseDir | Out-Null }
if (Test-Path $StagingDir) { Remove-Item -Path $StagingDir -Recurse -Force }
New-Item -ItemType Directory -Path $StagingDir | Out-Null

# 1. Publish self-contained win-x64 multi-file build (best practice for MSIX — no single-file temp extraction)
Write-Host 'Publishing self-contained win-x64 app for MSIX...'
& dotnet publish $AppProj `
    -c Release `
    -r win-x64 `
    --self-contained true `
    -p:PublishSingleFile=false `
    -p:SatelliteResourceLanguages=en `
    -p:DebugType=none `
    -p:DebugSymbols=false `
    ("-p:Version=" + $BaseVersion) `
    -o $StagingDir
if ($LASTEXITCODE -ne 0) { throw 'dotnet publish failed' }

# Remove unused .NET diagnostic helper to avoid AV/EDR false positives
Remove-Item (Join-Path $StagingDir 'createdump.exe') -Force -ErrorAction SilentlyContinue

# 2. Copy AppxManifest.xml (sync Identity Version only, preserving <?xml version="1.0"?>) and MSIX visual Assets
$AppxXml = Get-Content -Path (Join-Path $MsixSrcDir 'AppxManifest.xml') -Raw -Encoding UTF8
$AppxXml = [regex]::Replace($AppxXml, '(<Identity\b[^>]*?\bVersion=")[^"]+(")', ('${1}' + $MsixVersion + '${2}'))
[System.IO.File]::WriteAllText((Join-Path $StagingDir 'AppxManifest.xml'), $AppxXml, (New-Object System.Text.UTF8Encoding($false)))

$AssetsDst = Join-Path $StagingDir 'Assets'
Copy-Item -Path (Join-Path $MsixSrcDir 'Assets') -Destination $AssetsDst -Recurse -Force

# 3. Generate a SINGLE unified resources.pri (remove <packaging> split config so single .msix passes Store validation)
$PriConfig = Join-Path $ReleaseDir 'priconfig.xml'
if (Test-Path $PriConfig) { Remove-Item $PriConfig -Force }
& $MakePri createconfig /cf $PriConfig /dq en-US /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'makepri createconfig failed' }

$PriXml = Get-Content -Path $PriConfig -Raw -Encoding UTF8
$PriXml = [regex]::Replace($PriXml, '<packaging>[\s\S]*?</packaging>', '')
[System.IO.File]::WriteAllText($PriConfig, $PriXml, (New-Object System.Text.UTF8Encoding($false)))

& $MakePri new /pr $StagingDir /cf $PriConfig /mn (Join-Path $StagingDir 'AppxManifest.xml') /of (Join-Path $StagingDir 'resources.pri') /o | Out-Null
if ($LASTEXITCODE -ne 0) { throw 'makepri new failed' }
Remove-Item $PriConfig -Force -ErrorAction SilentlyContinue

# Sanity check: ensure no split resources.*.pri files exist in staging
$splitPris = @(Get-ChildItem -Path $StagingDir -Filter 'resources.*.pri')
if ($splitPris.Count -gt 0) {
    throw ('Unexpected split PRI files found: ' + (($splitPris | ForEach-Object Name) -join ', '))
}
Write-Host '[OK] Generated single unified resources.pri'

# 4. Pack unsigned Store-ready .msix (Microsoft Store signs it automatically upon submission)
$MsixOut = Join-Path $ReleaseDir ("TabThumbSwitcher-v" + $BaseVersion + "-x64.msix")
if (Test-Path $MsixOut) { Remove-Item $MsixOut -Force }
& $MakeAppx pack /d $StagingDir /p $MsixOut /o
if ($LASTEXITCODE -ne 0) { throw 'makeappx pack failed' }

$SizeMB = [math]::Round((Get-Item $MsixOut).Length / 1MB, 2)
Write-Host ("[OK] Microsoft Store MSIX ready: " + $MsixOut + " (" + $SizeMB + " MB)") -ForegroundColor Green
