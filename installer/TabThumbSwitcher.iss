; TabThumb Switcher — Inno Setup 6 Installer Script
; Installs per-user (no Admin/UAC required) and syncs with the app's AutoStart setting.

#ifndef AppVersion
  #define AppVersion "1.1.0"
#endif

#ifndef SourceDir
  #define SourceDir "..\release\windows-portable"
#endif

#ifndef OutputDir
  #define OutputDir "..\release"
#endif

[Setup]
AppId={{8E9F4A21-6C4D-4F90-B87E-2A7D9B45C3E1}
AppName=TabThumb Switcher
AppVersion={#AppVersion}
AppPublisher=ArnyClaire
AppPublisherURL=https://github.com/ArnyClaire/TabThumbSwitcher
AppSupportURL=https://github.com/ArnyClaire/TabThumbSwitcher/issues
DefaultDirName={localappdata}\Programs\TabThumbSwitcher
DefaultGroupName=TabThumb Switcher
DisableProgramGroupPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
OutputDir={#OutputDir}
OutputBaseFilename=TabThumbSwitcher-Setup-v{#AppVersion}
SetupIconFile=..\app\Assets\app.ico
UninstallDisplayIcon={app}\TabThumbSwitcher.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
AppMutex=Local\TabThumbSwitcher_MV3_SingleInstance
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "autostart"; Description: "Start automatically in background when Windows starts"; GroupDescription: "Startup:"

[Files]
Source: "{#SourceDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\TabThumb Switcher"; Filename: "{app}\TabThumbSwitcher.exe"

[Registry]
; Matches AppSettings.cs Run key exactly so the in-app toggle stays in sync
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "TabThumbSwitcher"; ValueData: """{app}\TabThumbSwitcher.exe"" --minimized"; Flags: uninsdeletevalue; Tasks: autostart

[Run]
Filename: "{app}\TabThumbSwitcher.exe"; Description: "Launch TabThumb Switcher"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\TabThumbSwitcher"
