#!/usr/bin/env bash
# Packs the little app the way Linux tools do, and the way installers for Windows are made on Linux.
# usage: linux.sh <folder with "Tiny Notes"> <folder for the archives>
# needs: nsis rpm p7zip-full squashfs-tools zstd zip gcc gcc-mingw-w64-x86-64 dpkg-dev msitools
set -euo pipefail
APP="$(realpath "$1")/Tiny Notes"; mkdir -p "$2"; OUT="$(realpath "$2")"; W="$(mktemp -d)"
note() { echo "== $1"; }

note zip
(cd "$(dirname "$APP")" && zip -qr "$OUT/plain.zip" "Tiny Notes" && zip -qr0 "$OUT/stored.zip" "Tiny Notes" && zip -qrP secret "$OUT/locked.zip" "Tiny Notes")

note 7z
S=$(command -v 7z)
(cd "$APP" && $S a -bd -y -mx=9 "$OUT/solid-bcj2.7z" . >/dev/null
 $S a -bd -y -ms=off -mhc=off -m0=LZMA "$OUT/each-lzma.7z" . >/dev/null
 $S a -bd -y -mf=off -m0=LZMA2 "$OUT/solid-lzma2.7z" . >/dev/null
 $S a -bd -y -mf=BCJ -m0=LZMA2 "$OUT/solid-bcj.7z" . >/dev/null
 $S a -bd -y -m0=Copy "$OUT/copy.7z" . >/dev/null
 $S a -bd -y -m0=Deflate "$OUT/deflate.7z" . >/dev/null
 $S a -bd -y -m0=BZip2 "$OUT/bzip2.7z" . >/dev/null
 $S a -bd -y -psecret "$OUT/locked.7z" . >/dev/null
 $S a -bd -y -psecret -mhe=on "$OUT/locked-list.7z" . >/dev/null)

note tar
(cd "$(dirname "$APP")" && for c in gzip xz bzip2 zstd; do tar --sort=name --format=gnu "--$c" -cf "$OUT/gnu.tar.$c" "Tiny Notes"; done
 tar --sort=name --format=pax -cf "$OUT/pax.tar" "Tiny Notes"; gzip -9 "$OUT/pax.tar"
 tar --sort=name -cf - "Tiny Notes" | xz -9e --block-size=65536 -T2 > "$OUT/blocks.tar.xz"
 tar --sort=name -cf - "Tiny Notes" | xz -9e --x86 --lzma2 > "$OUT/x86.tar.xz"
 tar --sort=name -cf - "Tiny Notes" | xz --format=lzma > "$OUT/old.tar.lzma"
 tar --sort=name -cf - "Tiny Notes" | zstd -q -19 --long=27 > "$OUT/long.tar.zst"
 tar --sort=name -cf - "Tiny Notes" | zstd -q -1 > "$OUT/fast.tar.zst")

note deb
D="$W/deb"; mkdir -p "$D/DEBIAN" "$D/opt" "$D/usr/bin" "$D/usr/share/applications"; cp -r "$APP" "$D/opt/"; ln -s "/opt/Tiny Notes/Tiny Notes.exe" "$D/usr/bin/tiny-notes"
printf 'Package: tiny-notes\nVersion: 1.0.0\nArchitecture: amd64\nMaintainer: Nobody <nobody@example.com>\nDescription: Notes, tiny ones\n' > "$D/DEBIAN/control"
printf '[Desktop Entry]\nName=Tiny Notes\nExec="/opt/Tiny Notes/Tiny Notes.exe" %%U\nType=Application\n' > "$D/usr/share/applications/tiny-notes.desktop"
for z in xz zstd gzip; do dpkg-deb --root-owner-group "-Z$z" --build "$D" "$OUT/$z.deb" >/dev/null; done

note rpm
for z in w9.gzdio w7.xzdio w19.zstdio w9.bzdio; do
  R="$W/rpm-$z"; mkdir -p "$R"
  cat > "$R/t.spec" <<SPEC
Name: tiny-notes
Version: 1.0.0
Release: 1
Summary: Notes, tiny ones
License: MIT
BuildArch: x86_64
AutoReqProv: no
%define _binary_payload $z
%define __os_install_post %{nil}
%description
Notes, tiny ones.
%install
mkdir -p "%{buildroot}/opt"
cp -r "$APP" "%{buildroot}/opt/"
%files
"/opt/Tiny Notes"
SPEC
  rpmbuild --quiet -bb --define "_topdir $R" "$R/t.spec" >/dev/null 2>"$R/log" || { tail -5 "$R/log"; exit 1; }
  cp "$R"/RPMS/x86_64/*.rpm "$OUT/${z#*.}.rpm"
done

note squashfs
for c in gzip xz zstd lz4 lzo; do mksquashfs "$APP" "$OUT/$c.squashfs" -comp $c -all-root -noappend -no-progress -quiet >/dev/null; done
mksquashfs "$APP" "$OUT/plain-tables.squashfs" -comp gzip -noI -noD -noF -noX -all-root -noappend -no-progress -quiet >/dev/null
A="$W/AppDir"; mkdir -p "$A"; cp -r "$APP/." "$A/"; ln -s "Tiny Notes.exe" "$A/AppRun"; ln -s "Tiny Notes.exe" "$A/.DirIcon"
printf '[Desktop Entry]\nName=Tiny Notes\nExec=AppRun\nType=Application\n' > "$A/tiny-notes.desktop"
printf 'void _start(void){__asm__("mov $60,%%eax; xor %%edi,%%edi; syscall");}' > "$W/r.c"; gcc -static -nostdlib -Os -s -o "$W/runtime" "$W/r.c"
printf 'AI\x02' | dd of="$W/runtime" bs=1 seek=8 conv=notrunc status=none
for c in gzip zstd; do mksquashfs "$A" "$W/a.sq" -comp $c -all-root -noappend -no-progress -quiet >/dev/null; cat "$W/runtime" "$W/a.sq" > "$OUT/$c.AppImage"; rm "$W/a.sq"; done

note NSIS
nsis() { # name, compressor line, unicode, more
  cat > "$W/$1.nsi" <<NSI
Unicode $3
SetCompressor $2
Name "Tiny Notes"
OutFile "$OUT/$1.nsis.exe"
InstallDir "\$PROGRAMFILES64\\Tiny Notes"
RequestExecutionLevel user
Page directory
Page instfiles
Section "Main"
  SetOutPath "\$INSTDIR"
  File /r "$APP/*.*"
  SetOutPath "\$TEMP"
  File "/oname=helper-\$0.dat" "$APP/icudtl.dat"
  SetOutPath "\$INSTDIR"
  CreateDirectory "\$SMPROGRAMS\\Tiny Notes"
  CreateShortCut "\$SMPROGRAMS\\Tiny Notes\\Tiny Notes.lnk" "\$INSTDIR\\Tiny Notes.exe"
  WriteUninstaller "\$INSTDIR\\Uninstall.exe"
SectionEnd
Section "Uninstall"
  RMDir /r "\$INSTDIR"
SectionEnd
NSI
  makensis -V1 "$W/$1.nsi"
}
nsis lzma-solid "/SOLID lzma" true; nsis lzma-each "lzma" true; nsis zlib-each "zlib" true; nsis zlib-solid "/SOLID zlib" true
nsis bzip2-each "bzip2" true; nsis bzip2-solid "/SOLID bzip2" true; nsis ansi-lzma "/SOLID lzma" false; nsis ansi-zlib "zlib" false
# The way electron-builder does it: the app is in a 7z archive that's only stored.
(cd "$APP" && $S a -bd -y -ms=off -mhc=off -m0=LZMA -mtm=off "$W/app-64.7z" . >/dev/null)
cat > "$W/eb.nsi" <<NSI
Unicode true
SetCompressor zlib
Name "Tiny Notes"
OutFile "$OUT/electron-builder.nsis.exe"
InstallDir "\$LOCALAPPDATA\\Programs\\tiny-notes"
RequestExecutionLevel user
Page instfiles
Section "install"
  SetOutPath "\$INSTDIR"
  SetCompress off
  File "/oname=\$PLUGINSDIR\\app-64.7z" "$W/app-64.7z"
  SetCompress auto
  File "/oname=\$PLUGINSDIR\\notes.txt" "$APP/resources/Größe und Maß.txt"
SectionEnd
NSI
makensis -V1 "$W/eb.nsi"

note "Squirrel, and archives that unpack themselves"
N="$W/nupkg"; mkdir -p "$N/lib/net45" "$N/_rels"; cp -r "$APP/." "$N/lib/net45/"
printf '<?xml version="1.0"?><package><metadata><id>TinyNotes</id><version>1.0.0</version><title>Tiny Notes</title></metadata></package>' > "$N/TinyNotes.nuspec"
printf '<?xml version="1.0"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>' > "$N/[Content_Types].xml"
(cd "$N" && zip -qr "$OUT/TinyNotes-1.0.0-full.nupkg" .)
Z="$W/squirrel"; mkdir -p "$Z"; cp "$OUT/TinyNotes-1.0.0-full.nupkg" "$Z/"; printf 'MZ' > "$Z/Update.exe"; echo "0000 TinyNotes-1.0.0-full.nupkg 1" > "$Z/RELEASES"
(cd "$Z" && zip -qr "$W/payload.zip" .)
printf 'int start(void){return 0;}' > "$W/s.c"
printf '131 DATA "%s"\n1 RCDATA { "other" }\n' "$W/payload.zip" > "$W/s.rc"
x86_64-w64-mingw32-windres "$W/s.rc" "$W/s.o"
x86_64-w64-mingw32-gcc -nostdlib -s -Wl,--entry=start -o "$OUT/squirrel.exe" "$W/s.c" "$W/s.o"
x86_64-w64-mingw32-gcc -nostdlib -s -Wl,--entry=start -o "$W/bare.exe" "$W/s.c"
printf ';!@Install@!UTF-8!\nTitle="Tiny Notes"\nRunProgram="Tiny Notes.exe"\n;!@InstallEnd@!' > "$W/config.txt"
cat "$W/bare.exe" "$W/config.txt" "$OUT/solid-bcj2.7z" > "$OUT/sfx-7z.exe"
cat "$W/bare.exe" "$OUT/plain.zip" > "$OUT/sfx-zip.exe"

note msi
cat > "$W/t.wxs" <<'WXS'
<?xml version="1.0"?><Wix xmlns="http://schemas.microsoft.com/wix/2006/wi"><Product Id="*" UpgradeCode="12345678-1234-1234-1234-111111111111" Name="Tiny Notes" Version="1.0.0" Manufacturer="Nobody" Language="1033"><Package InstallerVersion="200" Compressed="yes"/><Media Id="1" Cabinet="product.cab" EmbedCab="yes"/>
<Directory Id="TARGETDIR" Name="SourceDir"><Directory Id="ProgramFilesFolder"><Directory Id="INSTALLDIR" Name="Tiny Notes"><Component Id="A" Guid="12345678-1234-1234-1234-222222222222"><File Id="exe" Source="APP/Tiny Notes.exe"/><File Id="lic" Source="APP/LICENSES.chromium.html"/><File Id="icu" Source="APP/icudtl.dat"/></Component>
<Directory Id="RES" Name="resources"><Component Id="B" Guid="12345678-1234-1234-1234-333333333333"><File Id="asar" Source="APP/resources/app.asar"/></Component></Directory></Directory></Directory></Directory>
<Feature Id="F" Level="1"><ComponentRef Id="A"/><ComponentRef Id="B"/></Feature></Product></Wix>
WXS
sed -i "s|APP/|$APP/|g" "$W/t.wxs"; wixl -o "$OUT/wixl.msi" "$W/t.wxs"
ls -la "$OUT"
