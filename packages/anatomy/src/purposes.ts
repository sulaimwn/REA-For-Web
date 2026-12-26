// What a borrowed function is for, judged by its name (and library). This is our reading of well-known
// names, not an REA finding, and the map says so.
import type { NodeOf } from './project.js';

export type Purpose =
  | 'files' | 'network' | 'registry' | 'programs' | 'loading' | 'windows' | 'devices' | 'crypto' | 'account' | 'threads' | 'memory'
  | 'console' | 'time' | 'environment' | 'text' | 'math' | 'errors' | 'startup' | 'plumbing' | 'other';

/** Most telling first: what a program reaches matters more than how it copies strings. */
export const PURPOSES: { id: Purpose; title: string; noun: string; does: string; everyday: boolean }[] = [
  { id: 'files', title: 'Files', noun: 'files', does: 'reads or writes files', everyday: false },
  { id: 'network', title: 'Network', noun: 'the network', does: 'uses the network', everyday: false },
  { id: 'registry', title: 'Windows registry', noun: 'the Windows registry', does: 'reads or writes the registry', everyday: false },
  { id: 'programs', title: 'Other programs', noun: 'other programs', does: 'starts or controls other programs', everyday: false },
  { id: 'loading', title: 'Loading code', noun: 'loading code', does: 'loads libraries while running', everyday: false },
  { id: 'windows', title: 'On-screen windows', noun: 'on-screen windows', does: 'shows windows or draws', everyday: false },
  { id: 'devices', title: 'Sound and devices', noun: 'sound and devices', does: 'uses devices or sound', everyday: false },
  { id: 'crypto', title: 'Encryption', noun: 'encryption', does: 'encrypts, hashes or makes random keys', everyday: false },
  { id: 'account', title: 'Users and permissions', noun: 'user accounts', does: 'checks users or permissions', everyday: false },
  { id: 'environment', title: 'System details', noun: 'system details', does: 'reads system details', everyday: false },
  { id: 'console', title: 'Printing and input', noun: 'printing', does: 'prints or reads input', everyday: true },
  { id: 'time', title: 'Date and time', noun: 'dates', does: 'reads the clock', everyday: true },
  { id: 'threads', title: 'Threads and locks', noun: 'threads', does: 'runs work in parallel', everyday: true },
  { id: 'memory', title: 'Memory', noun: 'memory', does: 'manages memory', everyday: true },
  { id: 'text', title: 'Text', noun: 'text', does: 'works with text', everyday: true },
  { id: 'math', title: 'Math', noun: 'math', does: 'does math', everyday: true },
  { id: 'errors', title: 'Errors', noun: 'errors', does: 'handles errors', everyday: true },
  { id: 'plumbing', title: 'Async and collections', noun: 'async work', does: 'waits for work or walks lists', everyday: true },
  { id: 'startup', title: 'Starting up', noun: 'starting up', does: 'starts and stops the program', everyday: true },
  { id: 'other', title: 'Other', noun: 'other things', does: 'does something else', everyday: true },
];
export const PURPOSE = new Map(PURPOSES.map((p) => [p.id, p]));

const words = (s: string) => new Set(s.trim().split(/\s+/u));

/** C library and POSIX names, without leading underscores and platform suffixes. */
const C_NAMES: [Purpose, Set<string>][] = [
  ['files', words(`fopen fopen64 fopen_s wfopen wfopen_s freopen fdopen wfdopen open open64 openat wopen sopen sopen_s wsopen wsopen_s creat read write pread pwrite readv writev lseek lseeki64 lseek64
    fread fread_unlocked fwrite fwrite_unlocked fclose fseek fseeki64 fseeko ftell ftelli64 ftello rewind fsync fdatasync truncate ftruncate chsize chsize_s stat stat64 fstat fstat64 lstat lstat64 fstatat stat64i32 wstat64 wstat64i32 fstat64i32 access faccessat waccess
    unlink wunlink remove wremove rename wrename renameat link symlink readlink realpath fullpath wfullpath mkdir wmkdir mkdirat rmdir wrmdir opendir fdopendir readdir readdir64 readdir_r closedir scandir nftw ftw glob globfree chmod wchmod fchmod chown fchown lchown utime utimes utimensat futimens umask
    flock lockf fcntl dup dup2 dup3 pipe pipe2 tmpfile mkstemp mkdtemp tempnam wtempnam tmpnam getcwd wgetcwd getdcwd chdir wchdir fchdir basename dirname splitpath wsplitpath makepath wmakepath splitpath_s wsplitpath_s makepath_s wmakepath_s findfirst64 findnext64 wfindfirst64 wfindnext64 findclose
    mmap munmap msync statfs fstatfs statvfs pathconf fpathconf copyfile fcopyfile sendfile getxattr setxattr listxattr eof tell filelength filelengthi64`)],
  ['network', words(`socket connect bind listen accept accept4 send sendto sendmsg recv recvfrom recvmsg shutdown getsockopt setsockopt getsockname getpeername getaddrinfo freeaddrinfo getnameinfo gethostbyname gethostbyaddr gethostname getservbyname getprotobyname
    inet_addr inet_ntoa inet_ntop inet_pton inet_aton htons htonl ntohs ntohl select poll ppoll epoll_create epoll_create1 epoll_ctl epoll_wait kqueue kevent socketpair if_nametoindex getifaddrs freeifaddrs gai_strerror res_init res_query`)],
  ['programs', words(`fork vfork execl execlp execle execv execvp execve execvpe wexecv wexecvp posix_spawn posix_spawnp spawnl spawnv spawnvp wspawnv wspawnvp system wsystem popen wpopen pclose wait waitpid waitid wait4 kill killpg ptrace prctl setsid setpgid getpgrp daemon nice getpriority setpriority sched_setaffinity sched_getaffinity
    posix_spawn_file_actions_init posix_spawnattr_init`)],
  ['loading', words('dlopen dlsym dlclose dlerror dladdr dl_iterate_phdr dyld_get_image_name dyld_image_count dyld_get_image_header dyld_register_func_for_add_image NSGetExecutablePath')],
  ['crypto', words('arc4random arc4random_buf arc4random_uniform getrandom getentropy crypt rand_s SecRandomCopyBytes CC_SHA1 CC_SHA256 CC_SHA512 CC_MD5 CCCrypt')],
  ['account', words('getuid geteuid getgid getegid setuid seteuid setgid setegid getlogin getlogin_r getpwnam getpwuid getpwuid_r getpwnam_r getgrgid getgrnam getgroups initgroups setgroups getauxval cap_get_proc issetugid')],
  ['threads', new Set<string>([...words(`beginthread beginthreadex endthread endthreadex sched_yield sem_init sem_wait sem_post sem_destroy sem_timedwait sem_open sem_close dispatch_async dispatch_sync dispatch_once dispatch_semaphore_create
    dispatch_semaphore_wait dispatch_semaphore_signal dispatch_queue_create dispatch_get_global_queue cxa_guard_acquire cxa_guard_release cxa_thread_atexit cxa_thread_atexit_impl tls_get_addr tlv_bootstrap tlv_atexit cthread_yield thrd_create thrd_join mtx_lock mtx_unlock`)])],
  ['memory', words(`malloc calloc realloc free cfree memalign aligned_alloc posix_memalign aligned_malloc aligned_free aligned_realloc recalloc msize expand malloc_usable_size malloc_size reallocarray mprotect madvise mlock munlock mlockall brk sbrk alloca heapmin set_new_mode set_new_handler callnewh
    memcpy memcpy_s memcpy_chk memmove memmove_s memmove_chk memset memset_chk memset_pattern4 memset_pattern8 memset_pattern16 bzero memccpy mempcpy bcopy Znwm Znam ZdlPv ZdaPv ZdlPvm ZdaPvm getpagesize`)],
  ['console', words(`printf printf_chk wprintf fprintf fprintf_chk fwprintf vprintf vprintf_chk vfprintf vfprintf_chk vfwprintf puts fputs fputws putchar putwchar putc fputc fputwc putw perror getc getchar getwchar fgetc fgets fgets_chk fgetws gets ungetc ungetwc getline getdelim scanf fscanf vscanf vfscanf sscanf isoc99_sscanf isoc99_scanf isoc99_fscanf isoc23_sscanf
    isatty ttyname fileno get_osfhandle open_osfhandle lock_file unlock_file setvbuf setbuf setbuffer setlinebuf fflush fflush_unlocked feof ferror clearerr stdio_common_vfprintf stdio_common_vfprintf_s stdio_common_vfwprintf stdio_common_vfscanf stdio_common_vsscanf acrt_iob_func iob_func iob setmode tcgetattr tcsetattr ioctl kbhit getch putch cputs syslog openlog closelog flockfile funlockfile overflow uflow srget swbuf`)],
  ['time', words(`time time64 time32 ftime ftime64 gettimeofday settimeofday clock clock_gettime clock_getres clock_gettime_nsec_np localtime localtime_r localtime_s localtime64 localtime64_s gmtime gmtime_r gmtime_s gmtime64 gmtime64_s mktime mktime64 mkgmtime mkgmtime64 timegm timelocal strftime strftime_l wcsftime strptime asctime ctime ctime64 difftime difftime64
    tzset tzname daylight timezone get_timezone get_daylight get_tzname nanosleep usleep sleep clock_nanosleep timerfd_create timer_create setitimer alarm mach_absolute_time mach_timebase_info`)],
  ['environment', words(`getenv getenv_s wgetenv wgetenv_s secure_getenv dupenv_s wdupenv_s putenv wputenv putenv_s wputenv_s setenv unsetenv environ wenviron p__environ p__wenviron get_environ uname sysconf sysinfo getrlimit setrlimit getrusage sysctl sysctlbyname getpid getppid gettid get_nprocs confstr getopt getopt_long getsystemcfg`)],
  ['text', new Set<string>([...words(`setlocale wsetlocale localeconv newlocale uselocale freelocale duplocale nl_langinfo configthreadlocale create_locale free_locale lc_codepage_func lc_locale_name_func lc_collate_cp_func getmbcp setmbcp
    atoi atol atoll atof atof_l wtoi wtoi64 wtof strtol strtoll strtoul strtoull strtod strtof strtold strtod_l strtoi64 strtoui64 wcstol wcstoul wcstod wcstoll wcstombs wcstombs_s mbstowcs mbstowcs_s wcsrtombs mbsrtowcs mbrtowc wcrtomb mbtowc wctomb mbrlen btowc wctob itoa itow i64toa i64tow ltoa ultoa ui64toa ui64tow itoa_s i64toa_s ltow ultow
    sprintf sprintf_s sprintf_chk snprintf snprintf_chk snwprintf snprintf_s vsprintf vsprintf_chk vsnprintf vsnprintf_chk vsnwprintf vasprintf asprintf vasprintf_chk asprintf_chk swprintf vswprintf stdio_common_vsprintf stdio_common_vsprintf_s stdio_common_vsnprintf_s stdio_common_vswprintf stdio_common_vswprintf_s stdio_common_vsnwprintf_s stdio_common_vswprintf_p scprintf scwprintf vscprintf vscwprintf
    memchr memrchr memcmp memmem memicmp bcmp iconv iconv_open iconv_close toupper tolower towupper towlower toascii tolower_l toupper_l isalnum isalpha isascii isblank iscntrl isdigit isgraph islower isprint ispunct isspace isupper isxdigit iswalnum iswalpha iswdigit iswspace iswprint iswupper iswlower iswctype wctype isctype isleadbyte ctype_b_loc ctype_tolower_loc ctype_toupper_loc maskrune toupper_chk
    regcomp regexec regfree fnmatch basename_r pctype_func pctype pwctype_func ismbblead mbslen mbsinc mbsdec mbschr mbsrchr mbsicmp fcvt ecvt gcvt fcvt_s ecvt_s gcvt_s DefaultRuneLocale mb_cur_max mb_cur_max_func ctype_get_mb_cur_max wmemcpy wmemset wmemcmp wmemchr wmemmove`)])],
  ['math', words(`abs labs llabs fabs fabsf div ldiv lldiv qsort qsort_s qsort_r bsearch bsearch_s rand srand random srandom drand48 lrand48 srand48 rand_r acos acosf acosh acoshf asin asinf asinh asinhf atan atanf atan2 atan2f atanh atanhf cbrt cbrtf ceil ceilf copysign copysignf cos cosf cosh coshf erf erff erfc erfcf exp expf exp2 exp2f exp10 exp10f expm1 expm1f fdim fdimf floor floorf fma fmaf
    fmax fmaxf fmin fminf fmod fmodf frexp frexpf gamma lgamma lgamma_r lgammaf tgamma tgammaf hypot hypotf j0 j1 jn y0 y1 yn ldexp ldexpf ldexpl scalb scalbn scalbnf scalbln scalbln_ log logf log10 log10f log1p log1pf log2 log2f logb logbf ilogb modf modff nearbyint nearbyintf nextafter nextafterf nexttoward nexttowardf pow powf remainder remainderf remquo rint rintf lrint llrint round roundf lround llround significand drem sin sinf sincos sincosf sinh sinhf
    sqrt sqrtf tan tanf tanh tanhf trunc truncf finite isnan isinf isfinite fpclassify fpclass dclass fdclass ldclass dsign fdsign dtest ldtest fdtest fegetround fesetround feclearexcept feraiseexcept controlfp controlfp_s control87 statusfp clearfp byteswap_ulong byteswap_ushort byteswap_uint64 rotl rotr rotl64 rotr64 libm_sse2_sin_precise libm_sse2_cos_precise`)],
  ['errors', words(`raise errno errno_location error strerror strerror_r strerror_s wcserror wcserror_s xpg_strerror_r doserrno assert wassert assert_fail assert_rtn stack_chk_fail stack_chk_guard fortify_fail chk_fail abort setjmp sigsetjmp longjmp siglongjmp intrinsic_setjmp intrinsic_setjmpex setjmp3 signal sigaction sigprocmask pthread_sigmask sigemptyset sigfillset sigaddset sigdelset sigaltstack sigsuspend sigwait backtrace backtrace_symbols backtrace_symbols_fd
    seh_filter_exe seh_filter_dll invalid_parameter_noinfo invalid_parameter_noinfo_noreturn set_invalid_parameter_handler set_thread_local_invalid_parameter_handler C_specific_handler C_specific_handler_noexcept CxxFrameHandler3 CxxFrameHandler4 CxxThrowException std_exception_copy std_exception_destroy std_terminate std_type_info_compare std_type_info_destroy_list terminate except_handler3 except_handler4_common cxa_throw cxa_rethrow cxa_begin_catch cxa_end_catch cxa_allocate_exception cxa_free_exception
    gxx_personality_v0 gcc_personality_v0 Unwind_Resume Unwind_Backtrace Unwind_GetIP Unwind_RaiseException cxa_pure_virtual purecall set_purecall_handler crt_debugger_hook warn warnx err errx verr vwarn current_exception current_exception_context RTDynamicCast RTtypeid dynamic_cast`)],
  ['startup', words(`exit Exit quick_exit cexit c_exit atexit crt_atexit crt_at_quick_exit at_quick_exit cxa_atexit cxa_finalize onexit dllonexit execute_onexit_table initialize_onexit_table register_onexit_function register_thread_local_exe_atexit_callback initterm initterm_e set_app_type set_fmode get_fmode p__fmode p__commode setusermatherr configure_narrow_argv configure_wide_argv initialize_narrow_environment initialize_wide_environment
    get_initial_narrow_environment get_initial_wide_environment get_narrow_winmain_command_line get_wide_winmain_command_line getmainargs wgetmainargs p___argc p___argv p___wargv argc argv wargv acmdln wcmdln p__acmdln p__wcmdln amsg_exit XcptFilter libc_start_main libc_start_call_main libc_init_first gmon_start__ gmon_start ITM_registerTMCloneTable ITM_deregisterTMCloneTable libc_csu_init libc_csu_fini crt_terminate cxa_demangle
    chkstk chkstk_darwin lconv_init dyld_stub_binder objc_autoreleasePoolPush objc_autoreleasePoolPop register_frame_info deregister_frame_info except_table get_startup_file_mode controlfp_init`)],
];

/** Win32 names, matched after a trailing A/W is optional. First match wins. */
const WIN32: [Purpose, RegExp][] = [
  // Handles belong to whatever opened them, so closing one says nothing.
  ['other', /^((Close|Duplicate)Handle|(Get|Set)HandleInformation|GetCurrentProcess(Id)?)$/u],
  ['registry', /^(Reg[A-Z]|SHGetValue|SHSetValue|SHDeleteKey|SHRegGet|Nt(Open|Create|Query|Set|Enumerate)(Value)?Key)/u],
  ['network', /^(WSA|Internet|Http[A-Z]|WinHttp|URLDownload|URLOpen|Dns|Wlan|Inet|GetAdaptersInfo|GetAdaptersAddresses|GetNetworkParams|IcmpSend|GetTcp|GetExtendedTcp|GetUdp|NetApi|Net(User|Share|Wksta|Server|Local)|WNet|getaddrinfo|FreeAddrInfo|GetAddrInfo|GetNameInfo|InetPton|InetNtop|Ftp[A-Z])/u],
  ['programs', /^(CreateProcess|OpenProcess$|OpenProcessToken|TerminateProcess|ShellExecute|WinExec|GetExitCodeProcess|CreateToolhelp32Snapshot|Process32|Thread32|Module32|EnumProcess|GetProcessImageFileName|QueryFullProcessImageName|GetModuleFileNameEx|WriteProcessMemory|ReadProcessMemory|VirtualAllocEx|VirtualFreeEx|VirtualProtectEx|VirtualQueryEx|CreateRemoteThread|NtCreateThreadEx|QueueUserAPC|DebugActiveProcess|AssignProcessToJobObject|CreateJobObject|SetInformationJobObject|TerminateJobObject|OpenSCManager|OpenService|CreateService|StartService|ControlService|DeleteService|QueryServiceStatus|CloseServiceHandle|SetServiceStatus|RegisterServiceCtrlHandler|EnumServicesStatus|ChangeServiceConfig|GetPriorityClass|SetPriorityClass|GetProcessId|WaitForInputIdle|CreateNamedPipe|ConnectNamedPipe|WaitNamedPipe|PeekNamedPipe|CreatePipe|SetNamedPipeHandleState|DisconnectNamedPipe|TransactNamedPipe|CallNamedPipe)/u],
  ['loading', /^(LoadLibrary|GetProcAddress|FreeLibrary|GetModuleHandle|GetModuleFileName|LdrLoadDll|LdrGetProcedureAddress|AddDllDirectory|SetDllDirectory|SetDefaultDllDirectories|DisableThreadLibraryCalls|LoadResource|FindResource|LockResource|SizeofResource|FreeResource|EnumResource)/u],
  ['crypto', /^(Crypt[A-Z]|BCrypt|NCrypt|Cert[A-Z]|SystemFunction036|RtlGenRandom|WinVerifyTrust|CryptProtectData|CryptUnprotectData|PFX|Ssl[A-Z]|AcquireCredentialsHandle|InitializeSecurityContext|EncryptMessage|DecryptMessage)/u],
  ['account', /^(LookupAccount|LookupPrivilege|AdjustTokenPrivileges|GetTokenInformation|SetTokenInformation|OpenThreadToken|DuplicateToken|ImpersonateLoggedOnUser|RevertToSelf|LogonUser|GetUserName|CheckTokenMembership|AllocateAndInitializeSid|FreeSid|EqualSid|CopySid|GetLengthSid|IsValidSid|ConvertSidToStringSid|ConvertStringSidToSid|ConvertStringSecurityDescriptor|SetSecurityDescriptor|InitializeSecurityDescriptor|SetSecurityInfo|GetSecurityInfo|SetNamedSecurityInfo|GetNamedSecurityInfo|SetEntriesInAcl|InitializeAcl|AddAccess|CreateWellKnownSid|IsUserAnAdmin|SetFileSecurity|GetFileSecurity|SetKernelObjectSecurity|MapGenericMask|AccessCheck|LsaOpenPolicy|LsaClose|CreateRestrictedToken|CreateProcessAsUser)/u],
  ['devices', /^(wave(In|Out)|midi|mixer|PlaySound|mci[A-Z]|SetupDi|CM_|HidD_|HidP_|DeviceIoControl|joy|XInput|capCreate|RegisterDeviceNotification|DirectSound|WinUsb|EnumPrinters|OpenPrinter|StartDoc|WritePrinter|ClosePrinter|timeBeginPeriod|timeEndPeriod|timeGetDevCaps)/u],
  ['files', /^(CreateFile|OpenFile|ReadFile|WriteFile|CopyFile|MoveFile|DeleteFile|ReplaceFile|SetEndOfFile|SetFile|GetFile|FlushFileBuffers|LockFile|UnlockFile|FindFirst|FindNext|FindClose|CreateDirectory|RemoveDirectory|GetTempPath|GetTempFileName|GetFullPathName|GetLongPathName|GetShortPathName|GetCurrentDirectory|SetCurrentDirectory|SearchPath|GetDriveType|GetLogicalDrive|GetDiskFreeSpace|GetVolume|CreateHardLink|CreateSymbolicLink|ReadDirectoryChanges|MapViewOfFile|UnmapViewOfFile|CreateFileMapping|OpenFileMapping|SHGetFolderPath|SHGetKnownFolderPath|SHGetSpecialFolder|SHFileOperation|SHCreateDirectory|SHGetPathFromIDList|Path[A-Z]|GetPrivateProfile|WritePrivateProfile|GetFinalPathNameByHandle|NtCreateFile|NtReadFile|NtWriteFile|NtQueryInformationFile|NtQueryDirectoryFile|CancelIo|GetOverlappedResult|AreFileApisANSI|SetFileApisTo|BackupRead|EncryptFile|DecryptFile|Wow64DisableWow64FsRedirection|Wow64RevertWow64FsRedirection)/u],
  ['console', /^(GetConsole|SetConsole|WriteConsole|ReadConsole|AllocConsole|AttachConsole|FreeConsole|GetStdHandle|SetStdHandle|FlushConsole|PeekConsole|FillConsole|ScrollConsole|GetNumberOfConsole|OutputDebugString|CreateConsoleScreenBuffer|GenerateConsoleCtrlEvent|GetCommandLine|CommandLineToArgv)/u],
  ['time', /^(GetSystemTime|SetSystemTime|GetLocalTime|GetTickCount|QueryPerformance|FileTimeTo|SystemTimeTo|TzSpecificLocalTime|GetTimeZone|GetDynamicTimeZone|LocalFileTime|CompareFileTime|GetTimeFormat|GetDateFormat|timeGetTime|GetProcessTimes|GetThreadTimes|DosDateTime|NtQuerySystemTime)/u],
  ['threads', /^(CreateThread|ExitThread|TerminateThread|ResumeThread|SuspendThread|OpenThread|SwitchToThread|SetThread|GetThread|GetCurrentThread|GetExitCodeThread|Sleep|WaitFor|SignalObjectAndWait|MsgWaitFor|CreateEvent|OpenEvent|SetEvent|ResetEvent|PulseEvent|CreateMutex|OpenMutex|ReleaseMutex|CreateSemaphore|OpenSemaphore|ReleaseSemaphore|InitializeCriticalSection|EnterCriticalSection|TryEnterCriticalSection|LeaveCriticalSection|DeleteCriticalSection|InitializeSRWLock|AcquireSRWLock|ReleaseSRWLock|TryAcquireSRWLock|InitializeConditionVariable|SleepConditionVariable|Wake(All)?ConditionVariable|InitOnce|Tls(Alloc|Free|Get|Set)|Fls(Alloc|Free|Get|Set)|Interlocked|InitializeSListHead|CreateThreadpool|SubmitThreadpool|CloseThreadpool|SetThreadpool|WaitForThreadpool|QueueUserWorkItem|CreateIoCompletionPort|GetQueuedCompletionStatus|PostQueuedCompletionStatus|CreateTimerQueue|DeleteTimerQueue|CreateWaitableTimer|SetWaitableTimer|CancelWaitableTimer|ConvertThreadToFiber|CreateFiber|SwitchToFiber|DeleteFiber|RegisterWaitForSingleObject|UnregisterWait|GetProcessAffinityMask|SetProcessAffinityMask|WaitOnAddress|WakeByAddress|AvSetMm|AvRevertMm)/u],
  ['memory', /^(Heap[A-Z]|GetProcessHeap|Virtual(Alloc|Free|Protect|Query|Lock|Unlock)|Global(Alloc|Free|Lock|Unlock|ReAlloc|Size|MemoryStatus|Handle)|Local(Alloc|Free|Lock|Unlock|ReAlloc|Size)|CoTaskMem|SysAllocString|SysFreeString|SysStringLen|RtlMoveMemory|RtlZeroMemory|RtlCopyMemory|RtlFillMemory|FlushInstructionCache|GetLargePageMinimum)/u],
  ['errors', /^(GetLastError|SetLastError|SetErrorMode|GetErrorMode|SetUnhandledExceptionFilter|UnhandledExceptionFilter|RaiseException|RaiseFailFastException|RtlCaptureContext|RtlLookupFunctionEntry|RtlVirtualUnwind|RtlUnwind|RtlPcToFileHeader|AddVectoredExceptionHandler|RemoveVectoredExceptionHandler|IsDebuggerPresent|CheckRemoteDebuggerPresent|DebugBreak|FormatMessage|FatalAppExit|MiniDumpWriteDump|Sym[A-Z]|StackWalk|CaptureStackBackTrace|RtlCaptureStackBackTrace|ReportEvent|RegisterEventSource|DeregisterEventSource|OpenEventLog|EventRegister|EventWrite|EventUnregister|Wer[A-Z])/u],
  ['environment', /^(GetEnvironment|SetEnvironment|FreeEnvironmentStrings|ExpandEnvironmentStrings|GetSystemInfo|GetNativeSystemInfo|GetVersion|VerifyVersionInfo|VerSetConditionMask|RtlGetVersion|IsProcessorFeaturePresent|GetComputerName|GetSystemDirectory|GetWindowsDirectory|GetSystemWow64Directory|IsWow64Process|GetLocaleInfo|GetUserDefault|GetSystemDefault|GetThreadLocale|IsValidLocale|EnumSystemLocales|GetSystemPowerStatus|GetLogicalProcessorInformation|GetProductInfo|GetNumaHighest|LCID|GetGeoInfo|GetProcessMemoryInfo|GetSystemMetrics|SystemParametersInfo)/u],
  ['text', /^(MultiByteToWideChar|WideCharToMultiByte|CompareString|LCMapString|FoldString|GetStringType|IsValidCodePage|GetACP|GetOEMCP|GetCPInfo|CharUpper|CharLower|CharNext|CharPrev|CharToOem|OemToChar|IsChar|lstr|wsprintf|wvsprintf|Str(Cmp|Chr|Str|Cat|Cpy|Trim|Dup|ToInt|Format|Ret)|IsDBCSLeadByte|NormalizeString|EncodePointer|DecodePointer|UuidToString|UuidCreate|UuidFromString|StringFromGUID|StringFromCLSID|CLSIDFromString|GetUserDefaultLCID)/u],
  ['startup', /^(ExitProcess|GetStartupInfo|DllMain)/u],
];

const LIBRARY_PURPOSE: [RegExp, Purpose][] = [
  [/^(ws2_32|wsock32|wininet|winhttp|dnsapi|iphlpapi|urlmon|netapi32|mswsock|wlanapi|mpr|rasapi32|libcurl|libssl|libresolv|CFNetwork)/iu, 'network'],
  [/^(user32|gdi32|gdi32full|comctl32|comdlg32|uxtheme|dwmapi|gdiplus|d2d1|d3d\w*|dxgi|dwrite|opengl32|glu32|imm32|msimg32|usp10|AppKit|CoreGraphics|QuartzCore|libX11|libgtk|libgdk|libGL|libcairo|libpango|windowscodecs)/iu, 'windows'],
  [/^(bcrypt|bcryptprimitives|ncrypt|crypt32|cryptsp|wintrust|secur32|schannel|libcrypto|Security)/iu, 'crypto'],
  [/^(winmm|setupapi|hid|xinput\w*|dsound|avicap32|mf\w*|winspool|cfgmgr32|winusb|AudioToolbox|CoreAudio|AVFoundation|IOKit|libasound|libpulse|libusb)/iu, 'devices'],
  [/^(shell32|shlwapi|shcore)/iu, 'windows'],
  [/^(psapi|wtsapi32|tdh|dbghelp)/iu, 'programs'],
  [/-crt-math-/iu, 'math'], [/-crt-heap-/iu, 'memory'], [/-crt-stdio-/iu, 'console'], [/-crt-(string|convert|locale|multibyte|conio)-/iu, 'text'], [/-crt-time-/iu, 'time'],
  [/-crt-filesystem-/iu, 'files'], [/-crt-(environment|process)-/iu, 'environment'], [/-crt-runtime-/iu, 'startup'],
];

const cName = (name: string) => name.replace(/\$(INODE64|DARWIN_EXTSN|UNIX2003|NOCANCEL|1050)+.*$/u, '').replace(/^(__imp_|__isoc99_|__isoc23_)/u, '').replace(/^_+/u, '').replace(/(_chk|64_v2)$/u, '');

/** What an imported system function is for, or `other`. */
export function importPurpose(n: Pick<NodeOf<'native-import'>, 'entryPoint' | 'library'>): Purpose {
  const name = n.entryPoint;
  const bare = cName(name);
  for (const candidate of [bare, name.replace(/^_+/u, '')]) for (const [purpose, names] of C_NAMES) if (names.has(candidate)) return purpose;
  if (/^(pthread_|os_unfair_lock|dispatch_|thrd_|mtx_|cnd_|sem_)/u.test(bare)) return 'threads';
  if (/^(str|wcs|mbs|isw?|tow?)[a-z0-9_]+$/u.test(bare)) return 'text';
  for (const [purpose, pattern] of WIN32) if (pattern.test(name)) return purpose;
  const library = n.library.replace(/^.*\//u, '');
  for (const [pattern, purpose] of LIBRARY_PURPOSE) if (pattern.test(library)) return purpose;
  return 'other';
}

/** .NET library methods. REA doesn't name their class, so their own name and the types in their signature decide. */
const DOTNET: [Purpose, RegExp][] = [
  ['plumbing', /^(GetAwaiter|GetResult|get_IsCompleted|SetResult|SetException|SetStateMachine|AwaitUnsafeOnCompleted|AwaitOnCompleted|ConfigureAwait|get_Task|MoveNext|GetEnumerator|get_Current|Dispose|DisposeAsync|get_Result|Wait|WhenAll|WhenAny|Add|AddRange|Remove|RemoveAt|Clear|Contains|ContainsKey|TryGetValue|TryAdd|get_Item|set_Item|get_Count|get_Length|get_Keys|get_Values|ToList|ToArray|ToDictionary|Select|SelectMany|Where|OrderBy|OrderByDescending|GroupBy|First|FirstOrDefault|Last|LastOrDefault|Single|SingleOrDefault|Any|All|Sum|Max|Min|Skip|Take|Distinct|Concat|Cast|OfType|Sort|Reverse|Insert|IndexOf|get_HasValue|get_Value|GetValueOrDefault|Invoke|BeginInvoke|EndInvoke|Combine\b.*Delegate)$/u],
  ['files', /^((Read|Write|Append)All(Text|Lines|Bytes)(Async)?|ReadLines|OpenRead|OpenWrite|OpenText|CreateText|AppendText|CreateDirectory|Get(Files|Directories|FileSystemEntries|FileName|FileNameWithoutExtension|Extension|DirectoryName|FullPath|TempPath|TempFileName|FolderPath|CurrentDirectory|LastWriteTime|CreationTime|Drives)|Enumerate(Files|Directories)|SetAttributes|GetAttributes|ChangeExtension|IsPathRooted|HasExtension|CopyTo|CopyToAsync|ReadToEnd|ReadToEndAsync|ExtractToDirectory|CreateFromDirectory)$/u],
  ['network', /^((Get|Post|Put|Patch|Delete|Send)Async|Get(String|Stream|ByteArray)Async|Download(String|File|Data)(Async|TaskAsync)?|Upload(String|File|Data|Values)(Async|TaskAsync)?|GetResponse(Async|Stream)?|GetRequestStream(Async)?|ConnectAsync|GetHostEntry|GetHostAddresses|GetHostName|AcceptTcpClient|EnsureSuccessStatusCode|get_IsSuccessStatusCode|get_StatusCode|ReadAsStringAsync|ReadAsStreamAsync|ReadAsByteArrayAsync|set_BaseAddress|get_DefaultRequestHeaders)$/u],
  ['registry', /^(OpenSubKey|CreateSubKey|DeleteSubKey|DeleteSubKeyTree|OpenBaseKey|GetSubKeyNames|GetValueNames)$/u],
  ['programs', /^(WaitForExit|WaitForExitAsync|Kill|GetProcesses|GetProcessesByName|GetProcessById|GetCurrentProcess|set_FileName|set_Arguments|set_UseShellExecute|set_RedirectStandardOutput|get_StandardOutput|get_ExitCode)$/u],
  ['loading', /^(LoadFrom|LoadFile|CreateInstance|GetExecutingAssembly|GetEntryAssembly|GetCallingAssembly|GetMethod|GetMethods|GetProperty|GetProperties|GetField|GetConstructor|GetTypeFromHandle|GetCustomAttributes|GetManifestResourceStream|DefineMethod|Compile)$/u],
  ['crypto', /^(ComputeHash|HashData|CreateEncryptor|CreateDecryptor|TransformFinalBlock|Encrypt\w*|Decrypt\w*|GetBytes\w*Random|GenerateKey|GenerateIV|SignData|VerifyData|Protect|Unprotect)$/u],
  ['console', /^(Write|WriteLine|ReadLine|ReadKey|get_KeyAvailable|set_ForegroundColor|ResetColor|set_Title)$/u],
  ['time', /^(get_(Now|UtcNow|Today|Ticks|Elapsed|ElapsedMilliseconds|TotalSeconds|TotalMilliseconds)|AddDays|AddHours|AddMinutes|AddSeconds|FromSeconds|FromMilliseconds|FromMinutes|Delay|Sleep|StartNew)$/u],
  ['environment', /^(GetEnvironmentVariable|SetEnvironmentVariable|get_(MachineName|UserName|OSVersion|ProcessorCount|NewLine|Is64BitOperatingSystem|CurrentCulture|InvariantCulture)|GetCommandLineArgs)$/u],
  ['text', /^(Concat|Format|Substring|Split|Trim|TrimStart|TrimEnd|Replace|ToString|Join|Append|AppendLine|AppendFormat|StartsWith|EndsWith|ToLower|ToUpper|ToLowerInvariant|ToUpperInvariant|PadLeft|PadRight|Parse|TryParse|IsNullOrEmpty|IsNullOrWhiteSpace|Equals|op_Equality|op_Inequality|Compare|CompareOrdinal|GetString|GetBytes|ToBase64String|FromBase64String|IsMatch|Match|Matches|ToInt32|ToInt64|ToDouble|ToBoolean|Serialize|Deserialize|SerializeObject|DeserializeObject|get_Chars|ToCharArray|get_UTF8|get_ASCII)$/u],
  ['math', /^(Abs|Floor|Ceiling|Round|Sqrt|Pow|Sin|Cos|Log|Log10|Truncate|Next|NextDouble|NextBytes)$/u],
  ['threads', /^(Enter|Exit|TryEnter|Run|Set|Reset|WaitOne|Release|QueueUserWorkItem|CompareExchange|Increment|Decrement|Exchange|set_IsBackground)$/u],
];
const DOTNET_NAMESPACE: [RegExp, Purpose][] = [
  [/System\.Net\b/u, 'network'], [/System\.IO\b/u, 'files'], [/Environment\/SpecialFolder/u, 'files'], [/Microsoft\.Win32/u, 'registry'], [/System\.Security\.Cryptography/u, 'crypto'],
  [/System\.Diagnostics\.Process/u, 'programs'], [/System\.(Windows|Drawing)\b/u, 'windows'], [/System\.Reflection/u, 'loading'],
  [/System\.(Runtime\.CompilerServices|Threading\.Tasks|Collections|Linq|Nullable|Func|Action|Predicate|Delegate)/u, 'plumbing'], [/System\.(Text|Globalization)\b/u, 'text'], [/System\.(DateTime|TimeSpan)/u, 'time'], [/System\.Exception/u, 'errors'],
];
export function memberPurpose(n: Pick<NodeOf<'external-member'>, 'name' | 'parameterTypes' | 'returnType'>): Purpose {
  const signature = [...n.parameterTypes, n.returnType ?? ''].join(' ');
  const strings = n.parameterTypes.every((t) => t === 'string');
  // `File.Exists(path)`, `Path.Combine(a, b)` and friends share their names with other classes; string arguments tell them apart well enough.
  if (/^(Combine|Exists|Delete|Copy|Move)$/u.test(n.name) && strings && n.parameterTypes.length > 0) return 'files';
  if (n.name === 'Concat' && strings) return 'text';
  for (const [purpose, pattern] of DOTNET) if (pattern.test(n.name)) return purpose;
  for (const [pattern, purpose] of DOTNET_NAMESPACE) if (pattern.test(signature)) return purpose;
  return n.name === '.ctor' ? 'plumbing' : 'other';
}
