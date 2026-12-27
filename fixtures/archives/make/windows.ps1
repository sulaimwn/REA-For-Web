# Packs the little app the way Windows tools do. usage: windows.ps1 <folder with "Tiny Notes"> <folder for the archives>
param([string]$From, [string]$To)
$ErrorActionPreference = 'Stop'
New-Item -ItemType Directory -Force $To | Out-Null
$App = (Resolve-Path (Join-Path $From 'Tiny Notes')).Path; $Out = (Resolve-Path $To).Path
$W = Join-Path ([IO.Path]::GetTempPath()) ([Guid]::NewGuid()); New-Item -ItemType Directory $W | Out-Null

Write-Host '== makecab'
$files = Get-ChildItem -Recurse -File $App | Where-Object { $_.Length -gt 0 }
foreach ($kind in @(@('mszip', 'MSZIP', 0), @('lzx21', 'LZX', 21), @('lzx15', 'LZX', 15), @('none', 'NONE', 0))) {
  $ddf = @('.OPTION EXPLICIT', ".Set CabinetNameTemplate=$($kind[0]).cab", ".Set DiskDirectoryTemplate=$Out", '.Set MaxDiskSize=0', '.Set Cabinet=on', '.Set Compress=on', '.Set UniqueFiles=OFF')
  if ($kind[1] -eq 'NONE') { $ddf[5] = '.Set Compress=off' } else { $ddf += ".Set CompressionType=$($kind[1])" }
  if ($kind[1] -eq 'LZX') { $ddf += ".Set CompressionMemory=$($kind[2])" }
  $ddf += $files | ForEach-Object { $rel = $_.FullName.Substring($App.Length + 1); "`"$($_.FullName)`" `"$rel`"" }
  $at = Join-Path $W "$($kind[0]).ddf"; [IO.File]::WriteAllLines($at, $ddf, [Text.Encoding]::GetEncoding(1252))
  Push-Location $W; makecab /V0 /F $at | Out-Null; Pop-Location
}

Write-Host '== Inno Setup'
$iscc = @("${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 6\ISCC.exe", "$env:ProgramFiles\Inno Setup 7\ISCC.exe") | Where-Object { Test-Path $_ } | Select-Object -First 1
if (-not $iscc) { choco install innosetup -y --no-progress | Out-Null; $iscc = "${env:ProgramFiles(x86)}\Inno Setup 6\ISCC.exe" }
(Get-Item $iscc).VersionInfo.ProductVersion | Tee-Object (Join-Path $Out 'inno-version.txt')
foreach ($kind in @(@('solid-lzma2', 'lzma2/ultra64', 'yes'), @('each-lzma2', 'lzma2', 'no'), @('lzma', 'lzma', 'yes'), @('zip', 'zip', 'no'), @('bzip', 'bzip', 'no'), @('none', 'none', 'no'))) {
  $iss = @"
[Setup]
AppName=Tiny Notes
AppVersion=1.0.0
AppPublisher=Nobody
DefaultDirName={autopf}\Tiny Notes
OutputDir=$Out
OutputBaseFilename=inno-$($kind[0])
Compression=$($kind[1])
SolidCompression=$($kind[2])
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
[Files]
Source: "$App\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
Source: "$App\icudtl.dat"; DestDir: "{tmp}"; DestName: "helper.dat"; Flags: dontcopy
[Icons]
Name: "{autoprograms}\Tiny Notes"; Filename: "{app}\Tiny Notes.exe"
[Run]
Filename: "{app}\Tiny Notes.exe"; Flags: nowait postinstall
"@
  $at = Join-Path $W "$($kind[0]).iss"; [IO.File]::WriteAllText($at, $iss, (New-Object Text.UTF8Encoding $true)); & $iscc /Q $at; if ($LASTEXITCODE) { throw "ISCC failed: $($kind[0])" }
}

$Small = Join-Path $W 'small'; New-Item -ItemType Directory (Join-Path $Small 'resources') | Out-Null; Copy-Item "$App\resources\app.asar" (Join-Path $Small 'resources'); Copy-Item "$App\icudtl.dat" $Small; [IO.File]::WriteAllText((Join-Path $Small 'Tiny Notes.exe'), 'MZ')
$iss = @"
[Setup]
AppName=Tiny Notes
AppVersion=1.0.0
AppPublisher=Nobody
DefaultDirName={autopf}\Tiny Notes
OutputDir=$Out
OutputBaseFilename=acts-inno
Compression=lzma2
PrivilegesRequired=admin
[Files]
Source: "$Small\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion
[Icons]
Name: "{autoprograms}\Tiny Notes"; Filename: "{app}\Tiny Notes.exe"
Name: "{userstartup}\Tiny Notes"; Filename: "{app}\Tiny Notes.exe"; Parameters: "--hidden"
[Registry]
Root: HKCU; Subkey: "Software\Microsoft\Windows\CurrentVersion\Run"; ValueType: string; ValueName: "Tiny Notes"; ValueData: """{app}\Tiny Notes.exe"" --hidden"
Root: HKCR; Subkey: "tinynotes"; ValueType: string; ValueName: "URL Protocol"; ValueData: ""
Root: HKCR; Subkey: ".tiny"; ValueType: string; ValueName: ""; ValueData: "TinyNotes.Document"
[Run]
Filename: "{sys}\sc.exe"; Parameters: "create TinySync binPath= ""{app}\sync.exe"" start= auto"; Flags: runhidden
Filename: "{app}\Tiny Notes.exe"; Flags: nowait postinstall
[UninstallRun]
Filename: "{sys}\sc.exe"; Parameters: "delete TinySync"; RunOnceId: "del"
"@
$at = Join-Path $W 'acts.iss'; [IO.File]::WriteAllText($at, $iss, (New-Object Text.UTF8Encoding $true)); & $iscc /Q $at; if ($LASTEXITCODE) { throw 'ISCC failed: acts' }

Write-Host '== WiX'
$wix = if ($env:WIX) { Join-Path $env:WIX 'bin' } else { (Get-ChildItem "${env:ProgramFiles(x86)}\WiX Toolset v3*\bin" -Directory | Select-Object -First 1).FullName }
if ($wix) {
  foreach ($kind in @(@('wix-mszip', 'mszip'), @('wix-lzx', 'high'))) {
    $wxs = @"
<?xml version="1.0" encoding="utf-8"?><Wix xmlns="http://schemas.microsoft.com/wix/2006/wi"><Product Id="*" UpgradeCode="12345678-1234-1234-1234-111111111111" Name="Tiny Notes" Version="1.0.0" Manufacturer="Nobody" Language="1033" Codepage="1252"><Package InstallerVersion="500" Compressed="yes" Platform="x64"/><MediaTemplate EmbedCab="yes" CompressionLevel="$($kind[1])"/>
<Directory Id="TARGETDIR" Name="SourceDir"><Directory Id="ProgramFiles64Folder"><Directory Id="INSTALLDIR" Name="Tiny Notes"/></Directory><Directory Id="ProgramMenuFolder"/></Directory>
<Feature Id="F" Level="1"><ComponentGroupRef Id="All"/></Feature></Product></Wix>
"@
    $a = Join-Path $W "$($kind[0]).wxs"; $h = Join-Path $W "$($kind[0])-files.wxs"; [IO.File]::WriteAllText($a, $wxs)
    & "$wix\heat.exe" dir $App -nologo -cg All -dr INSTALLDIR -srd -gg -sfrag -sreg -scom -var var.App -out $h
    Push-Location $W; & "$wix\candle.exe" -nologo -arch x64 "-dApp=$App" $a $h; & "$wix\light.exe" -nologo -sval -spdb -out (Join-Path $Out "$($kind[0]).msi") "$($kind[0]).wixobj" "$($kind[0])-files.wixobj"; Pop-Location
  }
  $wxs = @"
<?xml version="1.0" encoding="utf-8"?><Wix xmlns="http://schemas.microsoft.com/wix/2006/wi"><Product Id="*" UpgradeCode="12345678-1234-1234-1234-555555555555" Name="Tiny Notes" Version="1.0.0" Manufacturer="Nobody" Language="1033" Codepage="1252"><Package InstallerVersion="500" Compressed="yes" Platform="x64" InstallScope="perMachine"/><MediaTemplate EmbedCab="yes"/>
<Directory Id="TARGETDIR" Name="SourceDir"><Directory Id="ProgramFiles64Folder"><Directory Id="INSTALLDIR" Name="Tiny Notes"><Component Id="Main" Guid="12345678-1234-1234-1234-666666666661"><File Id="exe" Source="$Small\Tiny Notes.exe" KeyPath="yes"><Shortcut Id="s1" Directory="ProgramMenuFolder" Name="Tiny Notes" WorkingDirectory="INSTALLDIR" Advertise="no"/></File><File Id="icu" Source="$Small\icudtl.dat"/>
<RegistryValue Root="HKCU" Key="Software\Microsoft\Windows\CurrentVersion\Run" Name="Tiny Notes" Type="string" Value="&quot;[INSTALLDIR]Tiny Notes.exe&quot; --hidden"/><RegistryValue Root="HKCR" Key="tinynotes" Name="URL Protocol" Type="string" Value=""/><Environment Id="p" Name="PATH" Action="set" Part="last" System="yes" Value="[INSTALLDIR]"/></Component>
<Component Id="Sync" Guid="12345678-1234-1234-1234-666666666662"><File Id="sync" Name="sync.exe" Source="$Small\Tiny Notes.exe" KeyPath="yes"/><ServiceInstall Id="svc" Name="TinySync" DisplayName="Tiny Sync" Type="ownProcess" Start="auto" ErrorControl="normal"/><ServiceControl Id="ctl" Name="TinySync" Start="install" Stop="both" Remove="uninstall"/></Component>
<Directory Id="RES" Name="resources"><Component Id="Code" Guid="12345678-1234-1234-1234-666666666663"><File Id="asar" Source="$Small\resources\app.asar" KeyPath="yes"/></Component></Directory></Directory></Directory><Directory Id="ProgramMenuFolder"/></Directory>
<CustomAction Id="Welcome" FileKey="exe" ExeCommand="--first-run" Return="asyncNoWait" Execute="deferred" Impersonate="no"/><InstallExecuteSequence><Custom Action="Welcome" After="InstallFiles">NOT Installed</Custom></InstallExecuteSequence>
<Feature Id="F" Level="1"><ComponentRef Id="Main"/><ComponentRef Id="Sync"/><ComponentRef Id="Code"/></Feature></Product></Wix>
"@
  $a = Join-Path $W 'acts.wxs'; [IO.File]::WriteAllText($a, $wxs); Push-Location $W; & "$wix\candle.exe" -nologo -arch x64 $a; & "$wix\light.exe" -nologo -sval -spdb -out (Join-Path $Out 'acts.msi') acts.wixobj; Pop-Location
  $b = Join-Path $W 'burn.wxs'
  [IO.File]::WriteAllText($b, "<?xml version=`"1.0`"?><Wix xmlns=`"http://schemas.microsoft.com/wix/2006/wi`"><Bundle Name=`"Tiny Notes`" Version=`"1.0.0`" Manufacturer=`"Nobody`" UpgradeCode=`"12345678-1234-1234-1234-444444444444`"><BootstrapperApplicationRef Id=`"WixStandardBootstrapperApplication.HyperlinkLicense`"><bal:WixStandardBootstrapperApplication xmlns:bal=`"http://schemas.microsoft.com/wix/BalExtension`" LicenseUrl=`"`"/></BootstrapperApplicationRef><Chain><MsiPackage SourceFile=`"$Out\wix-lzx.msi`"/></Chain></Bundle></Wix>")
  Push-Location $W; & "$wix\candle.exe" -nologo -ext WixBalExtension $b; & "$wix\light.exe" -nologo -sval -spdb -ext WixBalExtension -out (Join-Path $Out 'burn.exe') burn.wixobj; Pop-Location
}

Write-Host '== MSIX'
$makeappx = Get-ChildItem "${env:ProgramFiles(x86)}\Windows Kits\10\bin\*\x64\makeappx.exe" -ErrorAction SilentlyContinue | Sort-Object FullName | Select-Object -Last 1
if ($makeappx) {
  $M = Join-Path $W 'msix'; New-Item -ItemType Directory (Join-Path $M 'app') | Out-Null; Copy-Item -Recurse "$App\*" (Join-Path $M 'app')
  [IO.File]::WriteAllText((Join-Path $M 'AppxManifest.xml'), '<?xml version="1.0" encoding="utf-8"?><Package xmlns="http://schemas.microsoft.com/appx/manifest/foundation/windows10" xmlns:uap="http://schemas.microsoft.com/appx/manifest/uap/windows10" xmlns:rescap="http://schemas.microsoft.com/appx/manifest/foundation/windows10/restrictedcapabilities"><Identity Name="TinyNotes" Publisher="CN=Nobody" Version="1.0.0.0" ProcessorArchitecture="x64"/><Properties><DisplayName>Tiny Notes</DisplayName><PublisherDisplayName>Nobody</PublisherDisplayName><Logo>logo.png</Logo></Properties><Dependencies><TargetDeviceFamily Name="Windows.Desktop" MinVersion="10.0.17763.0" MaxVersionTested="10.0.22621.0"/></Dependencies><Resources><Resource Language="en-us"/></Resources><Applications><Application Id="App" Executable="app\Tiny Notes.exe" EntryPoint="Windows.FullTrustApplication"><uap:VisualElements DisplayName="Tiny Notes" Description="Notes" BackgroundColor="transparent" Square150x150Logo="logo.png" Square44x44Logo="logo.png"/></Application></Applications><Capabilities><rescap:Capability Name="runFullTrust"/></Capabilities></Package>')
  # A picture of one dot, since it wants to see one.
  [IO.File]::WriteAllBytes((Join-Path $M 'logo.png'), [Convert]::FromBase64String('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg=='))
  & $makeappx.FullName pack /o /d $M /p (Join-Path $Out 'tiny.msix') *> (Join-Path $Out 'msix-log.txt')
  $D = Join-Path $W 'bundle'; New-Item -ItemType Directory $D | Out-Null; Copy-Item (Join-Path $Out 'tiny.msix') (Join-Path $D 'TinyNotes_x64.msix')
  & $makeappx.FullName bundle /o /d $D /p (Join-Path $Out 'tiny.msixbundle') *>> (Join-Path $Out 'msix-log.txt')
}
if ($makeappx) {
  $N = Join-Path $W 'msix-acts'; Copy-Item -Recurse $M $N; Remove-Item -Recurse (Join-Path $N 'app'); Copy-Item -Recurse $Small (Join-Path $N 'app')
  $xml = [IO.File]::ReadAllText((Join-Path $N 'AppxManifest.xml')).Replace('</uap:VisualElements></Application>', '</Application>').Replace('Square44x44Logo="logo.png"/></Application>', 'Square44x44Logo="logo.png"/><Extensions><uap:Extension Category="windows.protocol"><uap:Protocol Name="tinynotes"/></uap:Extension><uap:Extension Category="windows.fileTypeAssociation"><uap:FileTypeAssociation Name="tiny"><uap:SupportedFileTypes><uap:FileType>.tiny</uap:FileType></uap:SupportedFileTypes></uap:FileTypeAssociation></uap:Extension><desktop:Extension Category="windows.startupTask" Executable="app\Tiny Notes.exe" EntryPoint="Windows.FullTrustApplication"><desktop:StartupTask TaskId="TinyNotes" Enabled="true" DisplayName="Tiny Notes"/></desktop:Extension></Extensions></Application>').Replace('xmlns:rescap=', 'xmlns:desktop="http://schemas.microsoft.com/appx/manifest/desktop/windows10" xmlns:rescap=')
  [IO.File]::WriteAllText((Join-Path $N 'AppxManifest.xml'), $xml); & $makeappx.FullName pack /o /d $N /p (Join-Path $Out 'acts.msix') *>> (Join-Path $Out 'msix-log.txt')
}
Compress-Archive -Path $App -DestinationPath (Join-Path $Out 'powershell.zip') -Force
Get-ChildItem $Out | Format-Table Length, Name
