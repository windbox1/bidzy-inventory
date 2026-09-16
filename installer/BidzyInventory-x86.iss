#define MyAppName "Bidzy Inventory"
#define MyAppVersion "2.5.5"
#define MyAppPublisher "Bidzy Computers Limited"
#define MyAppExeName "BidzyInventory.exe"

[Setup]
AppId={{B8D680E4-08B0-407F-98D7-85B390E562A4}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppPublisher={#MyAppPublisher}
DefaultDirName={autopf}\Bidzy Inventory
DefaultGroupName=Bidzy Inventory
DisableProgramGroupPage=yes
OutputDir=..\installer-output
OutputBaseFilename=BidzyInventory-Setup-x86
Compression=lzma2/ultra64
SolidCompression=yes
WizardStyle=modern
PrivilegesRequired=admin
ArchitecturesAllowed=x86compatible
UninstallDisplayIcon={app}\{#MyAppExeName}
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; GroupDescription: "Shortcuts:"; Flags: checkedonce

[Files]
Source: "..\dist-desktop-x86\{#MyAppExeName}"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\CLIENT_INSTALLATION.txt"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\prerequisites\MicrosoftEdgeWebview2Setup.exe"; DestDir: "{tmp}"; Flags: deleteafterinstall

[Icons]
Name: "{autoprograms}\Bidzy Inventory"; Filename: "{app}\{#MyAppExeName}"
Name: "{autodesktop}\Bidzy Inventory"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{tmp}\MicrosoftEdgeWebview2Setup.exe"; Parameters: "/silent /install"; StatusMsg: "Installing or repairing Microsoft Edge WebView2..."; Flags: runhidden waituntilterminated
Filename: "{app}\{#MyAppExeName}"; Description: "Launch Bidzy Inventory"; Flags: nowait postinstall skipifsilent
