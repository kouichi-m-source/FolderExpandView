; Inno Setup 6 用。GitHub Actions でビルドする
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#define MenuKey "Software\Classes\Directory\shell\OpenInExpandView"
; フォルダの中の何もない所を右クリックしたときのメニュー
#define BackMenuKey "Software\Classes\Directory\Background\shell\OpenInExpandView"

[Setup]
AppId={{7B0E5C52-3B0A-4F0C-9C57-2F6B1D9A8E41}
AppName=フォルダブラウザ
AppVersion={#AppVersion}
AppPublisher=kouichi.miyazaki
; ユーザーごとのインストール(管理者権限なし)
PrivilegesRequired=lowest
DefaultDirName={autopf}\FolderBrowser
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\FolderBrowser.exe
SetupIconFile=..\icon.ico
LicenseFile=..\LICENSE
OutputDir=..\dist
OutputBaseFilename=FolderBrowserSetup
Compression=lzma2
SolidCompression=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
WizardStyle=modern

[Languages]
Name: "japanese"; MessagesFile: "compiler:Languages\Japanese.isl"

[Tasks]
Name: "contextmenu"; Description: "フォルダの右クリックメニューに「このフォルダを展開ビューで開く」を追加する"
Name: "desktopicon"; Description: "デスクトップにアイコンを作成する"; Flags: unchecked

[Files]
Source: "..\dist\FolderBrowser\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\フォルダブラウザ"; Filename: "{app}\FolderBrowser.exe"
Name: "{autodesktop}\フォルダブラウザ"; Filename: "{app}\FolderBrowser.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "{#MenuKey}"; ValueType: string; ValueData: "このフォルダを展開ビューで開く"; Flags: uninsdeletekey; Tasks: contextmenu
Root: HKCU; Subkey: "{#MenuKey}"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\FolderBrowser.exe"; Tasks: contextmenu
Root: HKCU; Subkey: "{#MenuKey}\command"; ValueType: string; ValueData: """{app}\FolderBrowser.exe"" ""%1"""; Tasks: contextmenu
Root: HKCU; Subkey: "{#BackMenuKey}"; ValueType: string; ValueData: "このフォルダを展開ビューで開く"; Flags: uninsdeletekey; Tasks: contextmenu
Root: HKCU; Subkey: "{#BackMenuKey}"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\FolderBrowser.exe"; Tasks: contextmenu
Root: HKCU; Subkey: "{#BackMenuKey}\command"; ValueType: string; ValueData: """{app}\FolderBrowser.exe"" ""%V"""; Tasks: contextmenu

[Run]
Filename: "{app}\FolderBrowser.exe"; Description: "フォルダブラウザを起動する"; Flags: nowait postinstall skipifsilent

[Code]
function HasWebView2(): Boolean;
var
  Version: String;
  Key: String;
begin
  Key := 'Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}';
  Result :=
    (RegQueryStringValue(HKLM, 'SOFTWARE\WOW6432Node\' + Key, 'pv', Version) or
     RegQueryStringValue(HKCU, 'Software\' + Key, 'pv', Version)) and
    (Version <> '') and (Version <> '0.0.0.0');
end;

procedure CurStepChanged(CurStep: TSetupStep);
begin
  if (CurStep = ssPostInstall) and not HasWebView2() then
    SuppressibleMsgBox(
      '画面の表示に必要な「WebView2 ランタイム」が見つかりません。' + #13#10 +
      '次のページから入れてください。' + #13#10 + #13#10 +
      'https://developer.microsoft.com/microsoft-edge/webview2/',
      mbInformation, MB_OK, IDOK);
end;
