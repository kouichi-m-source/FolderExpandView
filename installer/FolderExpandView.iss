; Inno Setup 6 用。GitHub Actions でビルドする
#ifndef AppVersion
  #define AppVersion "0.0.0"
#endif
#define MenuKey "Software\Classes\Directory\shell\OpenInExpandView"
; フォルダの中の何もない所を右クリックしたときのメニュー
#define BackMenuKey "Software\Classes\Directory\Background\shell\OpenInExpandView"

[Setup]
AppId={{E2D8CFBC-230F-48C7-911E-202B9727AC93}
AppName=フォルダ展開ビュー
AppVersion={#AppVersion}
AppPublisher=kouichi.miyazaki
; ユーザーごとのインストール(管理者権限なし)
PrivilegesRequired=lowest
DefaultDirName={autopf}\FolderExpandView
DisableProgramGroupPage=yes
UninstallDisplayIcon={app}\FolderExpandView.exe
SetupIconFile=..\icon.ico
LicenseFile=..\LICENSE
OutputDir=..\dist
OutputBaseFilename=FolderExpandViewSetup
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
Source: "..\dist\FolderExpandView\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\フォルダ展開ビュー"; Filename: "{app}\FolderExpandView.exe"
Name: "{autodesktop}\フォルダ展開ビュー"; Filename: "{app}\FolderExpandView.exe"; Tasks: desktopicon

[Registry]
Root: HKCU; Subkey: "{#MenuKey}"; ValueType: string; ValueData: "このフォルダを展開ビューで開く"; Flags: uninsdeletekey; Tasks: contextmenu
Root: HKCU; Subkey: "{#MenuKey}"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\FolderExpandView.exe"; Tasks: contextmenu
Root: HKCU; Subkey: "{#MenuKey}\command"; ValueType: string; ValueData: """{app}\FolderExpandView.exe"" ""%1"""; Tasks: contextmenu
Root: HKCU; Subkey: "{#BackMenuKey}"; ValueType: string; ValueData: "このフォルダを展開ビューで開く"; Flags: uninsdeletekey; Tasks: contextmenu
Root: HKCU; Subkey: "{#BackMenuKey}"; ValueType: string; ValueName: "Icon"; ValueData: "{app}\FolderExpandView.exe"; Tasks: contextmenu
Root: HKCU; Subkey: "{#BackMenuKey}\command"; ValueType: string; ValueData: """{app}\FolderExpandView.exe"" ""%V"""; Tasks: contextmenu

[Run]
Filename: "{app}\FolderExpandView.exe"; Description: "フォルダ展開ビューを起動する"; Flags: nowait postinstall skipifsilent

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
