#define Product "Merrick's Asset Downloader"
#define Program "Merrick's Asset Downloader.exe"
#ifndef Version
#define Version "1.1.8"
#endif
#define LegacyID "1dfc16b4-99cf-5309-9ba0-4568565528d5"
#define ReleaseID "MerrickBro.AssetDownloader"
#ifdef UpgradeTest
  #define LegacyID "MerrickBro.AssetInstaller.Test.Legacy"
  #define ReleaseID "MerrickBro.AssetInstaller.Test.Upgrade"
#endif

[Setup]
AppId={#ReleaseID}
AppName={#Product}
AppVersion={#Version}
AppVerName={#Product} {#Version}
AppPublisher=MerrickBro
AppCopyright=Based on Roblox Asset Downloader by Clay (clay.rip)
DefaultDirName={code:Destination}
DefaultGroupName={#Product}
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
MinVersion=10.0.19041
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
#ifndef UpgradeTest
OutputDir=release
OutputBaseFilename=Roblox-Asset-Downloader-Setup-x64
Compression=lzma2/fast
#else
OutputBaseFilename=UpgradeTest
OutputDir=it
Compression=zip/1
#endif
SetupIconFile=app\asset.ico
UninstallDisplayIcon={app}\{#Program},0
UninstallDisplayName={#Product}
VersionInfoDescription={#Product} Setup
VersionInfoProductName={#Product}
VersionInfoProductVersion={#Version}.0
VersionInfoVersion={#Version}.0
VersionInfoCompany=MerrickBro
WizardStyle=modern dark polar
WizardImageFile=installer\mark-128.png
WizardImageStretch=no
WizardImageBackColor=$0D0803
WizardSmallImageFile=installer\mark-64.png
SolidCompression=yes
CloseApplications=yes
RestartApplications=no
SetupLogging=no
UsePreviousTasks=yes
Uninstallable=yes

[Tasks]
Name: "startmenu"; Description: "Add a Start menu shortcut"
Name: "desktop"; Description: "Add a desktop shortcut"

[Files]
Source: "payload\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
#ifndef UpgradeTest
Name: "{userprograms}\{#Product}"; Filename: "{app}\{#Program}"; WorkingDir: "{app}"; IconFilename: "{app}\{#Program}"; AppUserModelID: "privateAssetDownloader"; Tasks: startmenu
Name: "{userdesktop}\{#Product}"; Filename: "{app}\{#Program}"; WorkingDir: "{app}"; IconFilename: "{app}\{#Program}"; AppUserModelID: "privateAssetDownloader"; Tasks: desktop
#else
Name: "{src}\TestDesktop\{#Product}"; Filename: "{app}\{#Program}"; WorkingDir: "{app}"; IconFilename: "{app}\{#Program}"; AppUserModelID: "privateAssetDownloader"; Tasks: desktop
Name: "{src}\TestMenu\{#Product}"; Filename: "{app}\{#Program}"; WorkingDir: "{app}"; IconFilename: "{app}\{#Program}"; AppUserModelID: "privateAssetDownloader"; Tasks: startmenu
#endif

[Run]
Filename: "{app}\{#Program}"; WorkingDir: "{app}"; Flags: nowait; Check: ReopenApp
Filename: "{app}\{#Program}"; WorkingDir: "{app}"; Description: "Open {#Product}"; Flags: postinstall nowait skipifsilent

[UninstallDelete]
Type: dirifempty; Name: "{app}\locales"
Type: dirifempty; Name: "{app}\resources"
Type: dirifempty; Name: "{app}"

[Code]
const
  OldKey = 'Software\Microsoft\Windows\CurrentVersion\Uninstall\{#LegacyID}';
  OldPathKey = 'Software\{#LegacyID}';
  LegacyExe = 'privateAssetDownloader.exe';
  LegacyUninstaller = 'Uninstall privateAssetDownloader.exe';
  NewTitle = 'Merrick''s Asset Downloader';
var
  Upgrading: Boolean;
  OldFolder: String;

function LegacyRegistration(const Path: String): Boolean;
var
  Cmd, Ver, Folder: String;
begin
  Result := RegQueryStringValue(HKCU, OldKey, 'UninstallString', Cmd) and
    RegQueryStringValue(HKCU, OldKey, 'DisplayVersion', Ver) and
    RegQueryStringValue(HKCU, OldPathKey, 'InstallLocation', Folder) and
    (CompareText(RemoveBackslashUnlessRoot(Folder), Path) = 0) and
    (Ver = '1.1.4') and
    (CompareText(Cmd, '"' + AddBackslash(Path) + LegacyUninstaller + '" /currentuser') = 0);
end;


function WaitForExit(Handle: THandle; Milliseconds: Cardinal): Cardinal;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function OpenParent(Access: Cardinal; Inherit: Integer; Pid: Cardinal): THandle;
  external 'OpenProcess@kernel32.dll stdcall';
function CloseParent(Handle: THandle): Integer;
  external 'CloseHandle@kernel32.dll stdcall';

function WaitForClient: Boolean;
var
  Pid: Integer;
  Parent: THandle;
begin
  Result := True;
  Pid := StrToIntDef(ExpandConstant('{param:UPDATEPID|0}'), 0);
  if Pid <= 0 then exit;
  Parent := OpenParent($00100000, 0, Pid);
  if Parent = 0 then exit;
  Result := WaitForExit(Parent, 30000) = 0;
  CloseParent(Parent);
end;

function ReopenApp: Boolean;
begin
  Result := WizardSilent and (ExpandConstant('{param:REOPEN|0}') = '1');
end;

function InitializeSetup(): Boolean;
begin
#ifdef UpgradeTest
  OldFolder := ExpandConstant('{src}\Legacy');
#else
  OldFolder := ExpandConstant('{localappdata}\Programs\privateassetdownloader');
#endif
  Result := WaitForClient;
end;

function Destination(Param: String): String;
begin
  if LegacyRegistration(OldFolder) and FileExists(AddBackslash(OldFolder) + LegacyExe) then
    Result := OldFolder
  else
    Result := ExpandConstant('{localappdata}\Programs\Merrick''s Asset Downloader');
end;

function MatchesFile(const Path, Digest: String): Boolean;
begin
  Result := FileExists(Path) and (CompareText(GetSHA256OfFile(Path), Digest) = 0);
end;

function KnownPackage(const Path: String): Boolean;
var
  H: String;
begin
  Result := False;
  if not FileExists(Path) then exit;
  H := Uppercase(GetSHA256OfFile(Path));
  Result := (H = 'DC7B6C64EACD37D0D109932DD8351BCDFF5CEF6AB302005129AF33458CA5D29C') or
            (H = '96F4997EA589680DB32F19F619BF731CBD94ADDCDC4FA4855A06895A6D7ECF80') or
            (H = 'AAC179E3E3336D4E6682D3D412FA0290B3BC5E00CBA032A7EC8BFBC8F78BAB86') or
            (H = '0B0543637FAF87182D0852B396AAAA9B7B00D3EA86B2BF64FDF1C2F70CDC49DB');
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
var
  Base: String;
begin
  Result := '';
  Upgrading := False;
  Base := AddBackslash(WizardDirValue);
  if CompareText(Base, AddBackslash(OldFolder)) <> 0 then exit;
  if not FileExists(Base + LegacyExe) then exit;
  if not LegacyRegistration(OldFolder) or
     not MatchesFile(Base + LegacyExe, 'E85F7E2BE075D4E1A4E3F3EE24AD261283BE786E7BB06A87311364B531906FB2') or
     not MatchesFile(Base + LegacyUninstaller, '2726248644FF6F03122012C3B7A4E10039DCB3F039B5539D1EE4A531059699CE') or
     not KnownPackage(Base + 'resources\app.asar') then
  begin
    Result := 'A different version of Asset Downloader is in this folder. Setup has left it unchanged.';
    exit;
  end;
  Upgrading := True;
end;

procedure RemoveOldShortcut(const Dir, Title: String);
var
  Link: String;
  Shell, Shortcut: Variant;
begin
  Link := AddBackslash(Dir) + Title + '.lnk';
  if not FileExists(Link) then exit;
  try
    Shell := CreateOleObject('WScript.Shell');
    Shortcut := Shell.CreateShortcut(Link);
    if CompareText(Shortcut.TargetPath, AddBackslash(OldFolder) + LegacyExe) = 0 then
      DeleteFile(Link);
  except
    Log('A previous shortcut could not be checked.');
  end;
end;

procedure CurStepChanged(Step: TSetupStep);
var
  Base, Desk, Menu: String;
begin
  if (Step <> ssPostInstall) or not Upgrading then exit;
  Base := AddBackslash(OldFolder);
  if not FileExists(Base + 'Merrick''s Asset Downloader.exe') or not LegacyRegistration(OldFolder) then exit;
#ifdef UpgradeTest
  Desk := ExpandConstant('{src}\TestDesktop');
  Menu := ExpandConstant('{src}\TestMenu');
#else
  Desk := ExpandConstant('{userdesktop}');
  Menu := ExpandConstant('{userprograms}');
#endif
  RemoveOldShortcut(Menu,'privateAssetDownloader');
  RemoveOldShortcut(Desk,'privateAssetDownloader');
  RemoveOldShortcut(Menu,NewTitle);
  RemoveOldShortcut(Desk,NewTitle);
  if MatchesFile(Base+'resources\elevate.exe','9B1FBF0C11C520AE714AF8AA9AF12CFD48503EEDECD7398D8992EE94D1B4DC37') then
    DeleteFile(Base+'resources\elevate.exe');
  if MatchesFile(Base+'resources\app-update.yml','E9E7917C1D25386EC770A8F9FE71A580D63FDE52CA3050BD9FA75E080274F093') then
    DeleteFile(Base+'resources\app-update.yml');
  if MatchesFile(Base+'libEGL.dll','861036B8CD55F521B0C92A52994BF2BE950177A104D6665981E99584DE61C0C3') then
    DeleteFile(Base+'libEGL.dll');
  if MatchesFile(Base+'libGLESv2.dll','EAA4CAA6065E2B09B8EF1DC5E6C2DD7C55DC320C97BABA52725CE8F037F1FAD5') then
    DeleteFile(Base+'libGLESv2.dll');
  DeleteFile(Base + LegacyExe);
  DeleteFile(Base + LegacyUninstaller);
  RegDeleteKeyIncludingSubkeys(HKCU, OldKey);
  RegDeleteValue(HKCU, OldPathKey, 'InstallLocation');
  RegDeleteValue(HKCU, OldPathKey, 'KeepShortcuts');
  RegDeleteValue(HKCU, OldPathKey, 'ShortcutName');
  RegDeleteKeyIfEmpty(HKCU, OldPathKey);
end;
