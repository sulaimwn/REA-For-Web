// Libraries that come with Windows, Linux and macOS, as opposed to files a program brings along.
import { basename } from './project.js';

const WINDOWS = `activeds advapi32 advpack authz avicap32 avrt bcrypt bcryptprimitives bluetoothapis bthprops cabinet cfgmgr32 clusapi combase comctl32 comdlg32 comsvcs credui crypt32 cryptbase cryptsp cryptui
  dbgcore dbghelp dcomp ddraw devobj dnsapi dsound dssec dwmapi dwrite dxgi dxva2 esent evr faultrep fltlib gdi32 gdi32full gdiplus glu32 hid hhctrl httpapi imagehlp imm32 iphlpapi kernel32 kernelbase ksuser
  loadperf logoncli magnification mlang mmdevapi mpr msacm32 mscms mscoree msctf msftedit msi msimg32 mssign32 msvcirt msvcrt msvfw32 mswsock mscorlib ncrypt ndfapi netapi32 netutils newdev ninput normaliz ntdll ntdsapi ntmarta
  odbc32 odbccp32 ole32 oleacc oleaut32 oledlg olepro32 opengl32 pdh powrprof profapi propsys psapi rasapi32 rasdlg resutils riched20 riched32 rpcrt4 rstrtmgr rtutils samcli samlib schannel secur32 sensapi servicecore setupapi sfc shcore shell32 shfolder shlwapi slc srvcli sspicli
  tapi32 taskschd tbs tdh traffic ucrtbase uiautomationcore urlmon user32 userenv usp10 uxtheme version virtdisk vssapi webio websocket wer wevtapi wimgapi win32u windowscodecs winhttp wininet winmm winscard winspool winsqlite3 winsta wintrust winusb wkscli wlanapi wlanui wldap32 wldp wofutil ws2_32 wsock32 wtsapi32 xmllite xpsprint
  clr coreclr clrjit hostfxr hostpolicy`.split(/\s+/u);
const UNIX = 'libc libdl libm libpthread librt libresolv libutil libcrypt libnsl libgcc_s libstdc++ libc++ libc++abi libobjc libsystem'.split(' ');
const NAMES = new Set([...WINDOWS, ...UNIX]);
/** Families with a number or a longer name behind them. */
const FAMILY = /^(?:api-ms-win-|ext-ms-|vcruntime\d|msvcp\d|msvcr\d|concrt\d|d3d\w*$|d2d1|icu(?:uc|in)?$|mf\w*$|xinput|xaudio|x3daudio|ld-linux|ld-musl|linux-vdso|libsystem[._]|kernel\.appcore|system\.native)/u;

/** Whether a library is part of the operating system. Null when its name isn't a file's, so there's no telling. */
export function isSystemLibrary(library: string): boolean | null {
  const file = basename(library).toLowerCase();
  if (/^\/?(?:system\/library|usr\/lib)\//iu.test(library) || /\.framework\//u.test(library)) return !/@rpath|@executable_path|@loader_path/u.test(library);
  const name = file.replace(/(?:\.\w+)?\.dylib$|\.so[\d.]*$|\.(?:dll|drv|cpl|ocx|exe|sys)$/u, '');
  if (NAMES.has(name) || FAMILY.test(name)) return true;
  return name === file ? null : false;
}
