#define MyAppName "Bidzy Inventory"
#define MyAppVersion "2.5.8"
#define MyAppPublisher "Bidzy Computers Limited"
#define MyAppExeName "BidzyInventory.exe"

[Setup]
AppId={{6A74C880-76B4-4C11-92A7-D0408DBB8A2E}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\Bidzy Inventory
DefaultGroupName=Bidzy Inventory
DisableProgramGroupPage=yes
OutputDir=..\installer-output
OutputBaseFilename=BidzyInventory-Setup-x64
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\{#MyAppExeName}
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: checkedonce

[Files]
Source: "..\dist\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\CLIENT_INSTALLATION.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\prerequisites\MicrosoftEdgeWebview2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Icons]
Name: "{autoprograms}\Bidzy Inventory"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\Bidzy Inventory"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Installing or repairing Microsoft Edge WebView2..."; Flags: runhidden waituntilterminated
Filename: "{app}\{#MyAppExeName}"; Description: "Launch Bidzy Inventory"; Flags: nowait postinstall skipifsilent
