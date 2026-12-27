# Installers, packages and other archives

The same little app in everything that apps come in, for the tests of `packages/rea-adapter/src/unpack` and of the site
(`apps/web/e2e/installers.spec.ts`). Each file was made by the real tool, so a reader that only works on our own idea of a
format fails here.

- `expected.json` lists the app's files with their size and checksum. It has what trips readers up: a file longer than the
  pieces most formats pack things in, 150,000 zeros, an empty file, a name with umlauts and spaces, and a very long path.
- `make/app.mjs` writes the app. `make/linux.sh`, `make/mac.sh` and `make/windows.ps1` pack it.
- [The workflow](../../.github/workflows/archive-fixtures.yml) runs them on GitHub's Linux, Mac and Windows machines. Start it
  by hand, or push to the branch `make-archive-fixtures`. What comes out is on the branch `archive-fixtures-made`; copy what
  you need from there. Tools change with time, so the bytes won't be the same as these.

| Files | Made by |
| --- | --- |
| `*.nsis.exe` | NSIS 3 on Linux: LZMA, zlib and bzip2, each file by itself and all as one, Unicode and ANSI. `electron-builder.nsis.exe` keeps the app in a stored 7z archive, the way electron-builder does |
| `inno-*.sparse.json` | Inno Setup 6 on Windows. Only the parts that a reader looks at: the rest is 2 MB of Inno Setup itself |
| `squirrel.exe`, `sfx-7z.exe`, `sfx-zip.exe` | a small program with a ZIP among its resources, as Squirrel does it, or with an archive behind it |
| `*.msi`, `burn.exe` | WiX 3 on Windows (LZX and MSZIP), `wixl.msi` by msitools on Linux |
| `*.cab` | Windows' own `makecab` |
| `tiny.msix`, `tiny.msixbundle` | `makeappx` from the Windows SDK |
| `*.dmg` | a Mac's `hdiutil`: HFS+ and APFS, with every way of packing, and `ditto --hfsCompression` for files that the Mac itself packs |
| `*.pkg` | `pkgbuild` and `productbuild` |
| `*.deb`, `*.rpm` | `dpkg-deb`, `rpmbuild` |
| `*.squashfs`, `*.AppImage` | `mksquashfs`. The program in front of the AppImage is a stand-in of 1 KB |
| `*.tar.*`, `*.7z`, `*.zip` | GNU tar, 7-Zip, Info-ZIP, `ditto.zip` by a Mac, `powershell.zip` by PowerShell |
| `locked*` | the same with a password, which is `secret` |
| `acts*` | a smaller copy of the app, in installers that do more than copy files: they start with the system, add a service, a kind of link, a rule for the firewall, a place for updates, and run scripts. For what the map says about installing an app |
