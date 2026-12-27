#!/usr/bin/env bash
# Packs the little app the way a Mac does. usage: mac.sh <folder with "Tiny Notes"> <folder for the archives>
set -euo pipefail
APP="$1/Tiny Notes"; mkdir -p "$2"; OUT="$2"; W="$(mktemp -d)"
B="$W/stage/Tiny Notes.app/Contents"; mkdir -p "$B/MacOS" "$B/Resources" "$B/Frameworks/Electron Framework.framework/Versions/A/Resources"
cp "$APP/Tiny Notes.exe" "$B/MacOS/Tiny Notes"; cp -r "$APP/resources/." "$B/Resources/"; cp "$APP/LICENSES.chromium.html" "$APP/zeros.bin" "$APP/empty.txt" "$B/Resources/"
cp "$APP/icudtl.dat" "$B/Frameworks/Electron Framework.framework/Versions/A/Resources/"; cp "$APP/resources.pak" "$B/Frameworks/Electron Framework.framework/Versions/A/Electron Framework"
(cd "$B/Frameworks/Electron Framework.framework" && ln -s A Versions/Current && ln -s "Versions/Current/Electron Framework" "Electron Framework" && ln -s Versions/Current/Resources Resources)
cat > "$B/Info.plist" <<'P'
<?xml version="1.0" encoding="UTF-8"?><!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd"><plist version="1.0"><dict><key>CFBundleName</key><string>Tiny Notes</string><key>CFBundleExecutable</key><string>Tiny Notes</string><key>CFBundleIdentifier</key><string>com.example.tinynotes</string><key>CFBundleShortVersionString</key><string>1.0.0</string></dict></plist>
P
ln -s /Applications "$W/stage/Applications"
dmg() { hdiutil create -quiet -ov -volname "Tiny Notes 1.0.0" -srcfolder "$W/stage" -fs "$2" -format "$3" "$OUT/$1.dmg" "${@:4}"; ls -la "$OUT/$1.dmg"; }
dmg hfs-zlib HFS+ UDZO; dmg hfs-bzip2 HFS+ UDBZ; dmg hfs-lzfse HFS+ ULFO; dmg hfs-lzma HFS+ ULMO; dmg hfs-journaled HFS+J UDZO
dmg apfs-zlib APFS UDZO; dmg apfs-lzfse APFS ULFO; dmg apfs-lzma APFS ULMO
printf secret | hdiutil create -quiet -ov -volname "Tiny Notes" -srcfolder "$W/stage" -fs HFS+ -format UDZO -encryption AES-128 -stdinpass "$OUT/locked.dmg"
# Files the Mac itself packs, the way some apps are shipped.
mkdir -p "$W/packed"; ditto --hfsCompression "$W/stage/Tiny Notes.app" "$W/packed/Tiny Notes.app"
hdiutil create -quiet -ov -volname "Tiny Notes" -srcfolder "$W/packed" -fs HFS+ -format UDZO "$OUT/hfs-files-packed.dmg"
hdiutil create -quiet -ov -volname "Tiny Notes" -srcfolder "$W/packed" -fs APFS -format UDZO "$OUT/apfs-files-packed.dmg"
pkgbuild --quiet --root "$W/stage" --install-location /Applications --identifier com.example.tinynotes --version 1.0.0 "$OUT/component.pkg"
productbuild --quiet --package "$OUT/component.pkg" "$OUT/product.pkg"
pkgbuild --quiet --compression latest --min-os-version 12.0 --root "$W/stage" --install-location /Applications --identifier com.example.tinynotes --version 1.0.0 "$OUT/component-latest.pkg" || true
ditto -c -k --sequesterRsrc --keepParent "$W/stage/Tiny Notes.app" "$OUT/ditto.zip"
(cd "$W/stage" && find "Tiny Notes.app" -type f | sort | while read -r f; do printf '%s\t%s\t%s\n' "$(stat -f %z "$f")" "$(crc32 "$f" 2>/dev/null || true)" "$f"; done) > "$OUT/mac-expected.txt"
ls -la "$OUT"
