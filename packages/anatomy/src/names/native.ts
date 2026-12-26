// What functions borrowed from Windows, Linux and macOS libraries are for.
//
// Every answer here is our reading of a NAME, never an REA finding, and it says what code CAN do, not what it does.
// `weak`: the name fits but proves nothing alone (`CloseHandle`), so it must not open a card by itself.
// `runtime`: compilers put it in nearly every program, whoever wrote it.
// Checked against the imports of 610 Windows system programs, 97 developer tools and 245 POSIX tools.
import type { Purpose } from '../purposes.js';
import { w } from './split.js';

export interface ImportRule {
  purpose: Purpose;
  /** Names after `importForms()`; a RegExp is tried on the same forms. */
  test: RegExp | readonly string[];
  weak?: true;
  runtime?: true;
}

// Native imports: exact names first (any order), then patterns in order, then the library.
// Win32 names are written without their A/W suffix, C runtime names without leading underscores where possible.

export const IMPORT_NAMES: readonly (ImportRule & { test: readonly string[] })[] = [
  // --- compiler and C runtime plumbing: in nearly every program, whoever wrote it
  { purpose: 'startup', runtime: true, test: w(`
    _initterm _initterm_e _initialize_onexit_table _register_onexit_function _execute_onexit_table _crt_atexit _crt_at_quick_exit _cexit _c_exit
    _onexit __dllonexit atexit at_quick_exit _configure_wide_argv _configure_narrow_argv _initialize_wide_environment _initialize_narrow_environment
    _get_initial_wide_environment _get_initial_narrow_environment _get_wide_winmain_command_line _get_narrow_winmain_command_line
    __p___argc __p___argv __p___wargv __argc __argv __wargv __initenv __winitenv __p___initenv __p___winitenv __getmainargs __wgetmainargs
    _acmdln _wcmdln _pgmptr _wpgmptr __p__pgmptr __p__wpgmptr get_pgmptr get_wpgmptr __lconv_init __pioinfo __p__acmdln __p__wcmdln _set_app_type __set_app_type _seh_filter_exe _seh_filter_dll _XcptFilter _set_fmode _get_fmode _fmode __p__fmode
    _commode __p__commode __setusermatherr _set_new_mode _query_new_mode _set_new_handler _callnewh _controlfp _controlfp_s _control87 __control87_2 _clearfp _statusfp _fpreset
    _register_thread_local_exe_atexit_callback _register_thread_local_exit_callback _configthreadlocale _lock _unlock _amsg_exit
    _purecall _purecall_handler __cxa_pure_virtual __cxa_deleted_virtual __cxa_atexit __cxa_thread_atexit __cxa_thread_atexit_impl __cxa_finalize
    __cxa_guard_acquire __cxa_guard_release __cxa_guard_abort __std_type_info_destroy_list __std_type_info_compare __std_type_info_name __type_info_root_node __dynamic_cast
    __RTDynamicCast __RTtypeid __vcrt_InitializeCriticalSectionEx __telemetry_main_invoke_trigger __telemetry_main_return_trigger
    _ITM_registerTMCloneTable _ITM_deregisterTMCloneTable _ITM_RU1 _ITM_addUserCommitAction __gmon_start__ _Jv_RegisterClasses __TMC_END__
    __libc_start_main __libc_start_main_impl __libc_csu_init __libc_csu_fini __libc_init_first __libc_current_sigrtmin __libc_current_sigrtmax __uClibc_main
    _dl_relocate_static_pie __register_frame_info __deregister_frame_info __register_frame __deregister_frame __main _dll_crt0 dll_dllcrt0 msys_detach_dll cygwin_detach_dll cygwin_internal
    __getreent _impure_ptr dyld_stub_binder _tlv_bootstrap _tlv_atexit __tls_get_addr ___tls_get_addr __progname __progname_full program_invocation_name program_invocation_short_name
    ___chkstk_ms ___chkstk_darwin __chkstk_darwin __chkstk _chkstk _alloca_probe __alloca_probe _alloca_probe_16 __security_init_cookie __security_check_cookie _fltused __fltused
    InitializeSListHead DisableThreadLibraryCalls EncodePointer DecodePointer EncodeSystemPointer DecodeSystemPointer GetStartupInfo ApiSetQueryApiSetPresence IsApiSetImplemented
    NSGetArgc NSGetArgv NSGetEnviron NSGetProgname _NSGetArgc _NSGetArgv _NSGetEnviron _NSGetProgname`) },
  { purpose: 'errors', runtime: true, test: w(`
    __C_specific_handler __C_specific_handler_noexcept __CxxFrameHandler __CxxFrameHandler2 __CxxFrameHandler3 __CxxFrameHandler4 _CxxThrowException __CxxExceptionFilter
    __CxxDetectRethrow __CxxQueryExceptionSize __CxxRegisterExceptionObject __CxxUnregisterExceptionObject _except_handler3 _except_handler4_common _except_handler4 _local_unwind _local_unwind4
    _global_unwind2 __uncaught_exception __uncaught_exceptions __current_exception __current_exception_context __processing_throw __std_terminate terminate _is_exception_typeof
    __std_exception_copy __std_exception_destroy __intrinsic_setjmp __intrinsic_setjmpex __jump_unwind
    _set_invalid_parameter_handler _get_invalid_parameter_handler _set_thread_local_invalid_parameter_handler _invalid_parameter _invalid_parameter_noinfo _invalid_parameter_noinfo_noreturn _invoke_watson
    RtlCaptureContext RtlLookupFunctionEntry RtlVirtualUnwind RtlUnwind RtlUnwindEx RtlPcToFileHeader RtlAddFunctionTable RtlAddGrowableFunctionTable RtlGrowFunctionTable RtlDeleteGrowableFunctionTable RtlVirtualUnwind2 RtlDeleteFunctionTable RtlInstallFunctionTableCallback RtlRestoreContext
    UnhandledExceptionFilter SetUnhandledExceptionFilter IsDebuggerPresent __report_gsfailure __report_rangecheckfailure
    __gxx_personality_v0 __gxx_personality_seh0 __gxx_personality_sj0 __gcc_personality_v0 __gcc_personality_seh0 __objc_personality_v0 rust_eh_personality
    __cxa_throw __cxa_rethrow __cxa_begin_catch __cxa_end_catch __cxa_allocate_exception __cxa_free_exception __cxa_get_exception_ptr __cxa_current_exception_type __cxa_bad_cast __cxa_bad_typeid
    __cxa_throw_bad_array_new_length __cxa_call_unexpected __cxa_init_primary_exception __cxa_get_globals __cxa_get_globals_fast __cxa_uncaught_exceptions __cxa_demangle
    __stack_chk_fail __stack_chk_guard __stack_chk_fail_local __fortify_fail __chk_fail __ubsan_handle_type_mismatch`) },
  // Used by start-up code (the /GS security cookie reads clocks and ids; crash handling ends the process), and by many apps on purpose.
  { purpose: 'time', runtime: true, test: w('QueryPerformanceCounter GetSystemTimeAsFileTime') },
  { purpose: 'threads', runtime: true, test: w('GetCurrentThreadId TlsGetValue') },
  { purpose: 'processes', runtime: true, test: w('GetCurrentProcess GetCurrentProcessId TerminateProcess') },
  { purpose: 'system', runtime: true, test: w('IsProcessorFeaturePresent') },
  { purpose: 'loading', runtime: true, test: w('GetModuleHandle GetModuleHandleEx GetProcAddress DelayLoadFailureHook DelayLoadFailureHookLookup ResolveDelayLoadedAPI ResolveDelayLoadsFromDll __delayLoadHelper2 __delayLoadHelper') },
  { purpose: 'memory', runtime: true, test: w('VirtualQuery VirtualProtect GetProcessHeap HeapSetInformation') },

  // --- program start-up the author chose
  { purpose: 'startup', test: w(`
    exit _exit _Exit quick_exit ExitProcess GetCommandLine CommandLineToArgv getopt getopt_long getopt_long_only optarg optind opterr optopt optreset getprogname setprogname
    poptGetContext poptGetNextOpt argp_parse RegisterApplicationRestart daemon`) },

  // --- files
  { purpose: 'files', test: w(`
    CreateFile CreateFile2 OpenFile ReadFileEx WriteFileEx ReadFileScatter WriteFileGather DeleteFile CopyFile CopyFileEx CopyFile2 MoveFile MoveFileEx MoveFileWithProgress ReplaceFile
    GetFileAttributes GetFileAttributesEx SetFileAttributes GetFileSize GetFileSizeEx GetFileTime SetFileTime GetFileInformationByHandle GetFileInformationByHandleEx SetFileInformationByHandle
    GetFinalPathNameByHandle SetEndOfFile SetFilePointer SetFilePointerEx SetFileValidData LockFile LockFileEx UnlockFile UnlockFileEx OpenFileById ReOpenFile GetFileInformationByName NeedCurrentDirectoryForExePath
    FindFirstFile FindFirstFileEx FindNextFile FindClose FindFirstChangeNotification FindNextChangeNotification FindCloseChangeNotification ReadDirectoryChanges ReadDirectoryChangesEx FindFirstStream FindNextStream
    CreateDirectory CreateDirectoryEx RemoveDirectory SetCurrentDirectory GetTempFileName GetLongPathName GetShortPathName SearchPath
    GetDriveType GetLogicalDrives GetLogicalDriveStrings GetDiskFreeSpace GetDiskFreeSpaceEx GetVolumeInformation GetVolumeInformationByHandle GetVolumePathName GetVolumePathNamesForVolumeName
    GetVolumeNameForVolumeMountPoint SetVolumeMountPoint DeleteVolumeMountPoint FindFirstVolume FindNextVolume FindVolumeClose QueryDosDevice DefineDosDevice GetCompressedFileSize AreFileApisANSI SetFileApisToOEM
    CreateHardLink CreateSymbolicLink EncryptFile DecryptFile SHFileOperation SHCreateDirectory SHCreateDirectoryEx
    SHCreateItemFromParsingName SHCreateItemFromIDList SHParseDisplayName SHGetFileInfo SHEmptyRecycleBin SHOpenFolderAndSelectItems SHCreateStreamOnFile SHCreateStreamOnFileEx SHGetFolderLocation SHSetKnownFolderPath SHGetDiskFreeSpaceEx
    GetFileVersionInfo GetFileVersionInfoEx GetFileVersionInfoSize GetFileVersionInfoSizeEx VerQueryValue
    GetPrivateProfileString GetPrivateProfileInt GetPrivateProfileSection GetPrivateProfileSectionNames WritePrivateProfileString WritePrivateProfileSection GetProfileString GetProfileInt WriteProfileString
    NtCreateFile NtOpenFile NtReadFile NtWriteFile NtDeleteFile NtQueryDirectoryFile NtQueryInformationFile NtSetInformationFile NtQueryVolumeInformationFile NtQueryAttributesFile NtQueryFullAttributesFile NtFlushBuffersFile NtLockFile NtFsControlFile
    RtlDoesFileExists_U
    fopen wfopen freopen wfreopen fsopen wfsopen fopencookie open wopen openat creat wcreat sopen wsopen sopen_dispatch wsopen_dispatch stat fstat lstat fstatat wstat statx __xstat __fxstat __lxstat __fxstatat __xmknod access waccess faccessat faccessat2 eaccess euidaccess
    chmod wchmod fchmod fchmodat lchmod chown fchown lchown fchownat chflags fchflags utime futime wutime utimes futimes lutimes futimesat utimensat futimens unlink wunlink unlinkat remove wremove rename wrename renameat renameat2 renamex_np renameatx_np
    link linkat symlink symlinkat readlink readlinkat realpath canonicalize_file_name resolvepath mkdir wmkdir mkdirat rmdir wrmdir mknod mknodat mkfifo mkfifoat opendir fdopendir readdir readdir_r closedir rewinddir seekdir telldir dirfd scandir scandirat alphasort versionsort getdents getdirentries
    nftw ftw fts_open fts_read fts_children fts_set fts_close fts64_open fts64_read fts64_close glob globfree getcwd wgetcwd getdcwd wgetdcwd getwd get_current_dir_name chdir wchdir fchdir getdrive chdrive chroot pivot_root
    tmpfile tmpfile_s tmpnam wtmpnam tempnam wtempnam mktemp wmktemp mkstemp mkstemps mkostemp mkostemps mkdtemp umask umask_s getmaxstdio setmaxstdio truncate ftruncate chsize fallocate posix_fallocate posix_fadvise readahead flock lockf locking sync syncfs sync_file_range
    copy_file_range sendfile splice tee copyfile fcopyfile clonefile clonefileat fclonefileat getattrlist setattrlist fgetattrlist fsetattrlist getattrlistat mount umount umount2 statfs fstatfs statvfs fstatvfs getmntinfo getfsstat getmntent getmntent_r setmntent endmntent quotactl
    getxattr lgetxattr fgetxattr setxattr lsetxattr fsetxattr listxattr llistxattr flistxattr removexattr lremovexattr fremovexattr pathconf fpathconf fullpath wfullpath searchenv wsearchenv
    findfirst wfindfirst findnext wfindnext findclose inotify_init inotify_init1 inotify_add_watch inotify_rm_watch fanotify_init fanotify_mark
    cygwin_conv_path cygwin_create_path __cygwin_conv_path wcwd`) },
  // Take a path apart, without looking at the disk.
  { purpose: 'text', test: w('basename dirname splitpath wsplitpath makepath wmakepath') },
  // Say where a folder is, or work on something already open: a file, a pipe, a socket, the console or shared memory.
  { purpose: 'files', weak: true, test: w(`
    GetCurrentDirectory GetTempPath GetTempPath2 GetFullPathName GetWindowsDirectory GetSystemDirectory GetSystemWindowsDirectory GetSystemWow64Directory GetUserProfileDirectory GetAllUsersProfileDirectory GetProfilesDirectory
    SHGetFolderPath SHGetFolderPathAndSubDir SHGetKnownFolderPath SHGetKnownFolderIDList SHGetKnownFolderItem SHGetSpecialFolderPath SHGetSpecialFolderLocation SHGetPathFromIDList SHGetPathFromIDListEx
    RtlDosPathNameToNtPathName_U RtlDosPathNameToNtPathName_U_WithStatus RtlDosPathNameToRelativeNtPathName_U RtlGetFullPathName_U
    CreateFileMapping CreateFileMappingNuma CreateFileMappingFromApp OpenFileMapping MapViewOfFile MapViewOfFileEx MapViewOfFile3 UnmapViewOfFile UnmapViewOfFileEx FlushViewOfFile NtCreateSection NtMapViewOfSection NtUnmapViewOfSection
    ReadFile WriteFile CloseHandle GetFileType FlushFileBuffers DuplicateHandle GetHandleInformation SetHandleInformation CompareObjectHandles GetOverlappedResult GetOverlappedResultEx CancelIo CancelIoEx CancelSynchronousIo NtClose NtDuplicateObject
    CreateIoCompletionPort GetQueuedCompletionStatus GetQueuedCompletionStatusEx PostQueuedCompletionStatus SetFileCompletionNotificationModes SetFileIoOverlappedRange BindIoCompletionCallback
    fdopen wfdopen fclose fcloseall fread fwrite fgets fputs fgetc fputc getc putc getw putw ungetc fgetwc fputwc fgetws fputws getwc putwc ungetwc fwide fseek fseeko fseeki64 ftell ftello ftelli64 rewind fgetpos fsetpos feof ferror clearerr fflush flushall fpurge __fpurge __fpending setvbuf setbuf setbuffer setlinebuf
    fprintf vfprintf fwprintf vfwprintf fprintf_s fscanf vfscanf fwscanf getline getdelim fgetln fmemopen open_memstream open_wmemstream funopen flockfile funlockfile ftrylockfile lock_file unlock_file __stdio_common_vfprintf __stdio_common_vfwprintf __stdio_common_vfprintf_s __stdio_common_vfwprintf_s
    __stdio_common_vfscanf __stdio_common_vfwscanf __swbuf_r __srget_r __srget __swbuf __overflow __uflow __underflow fileno get_osfhandle open_osfhandle setmode wsetmode
    read write close readv writev pread pwrite preadv pwritev preadv2 pwritev2 lseek llseek lseeki64 tell telli64 filelength filelengthi64 commit fsync fdatasync eof
    dup dup2 dup3 fcntl aio_read aio_write aio_error aio_return aio_suspend aio_cancel lio_listio io_uring_setup io_uring_enter io_setup io_submit io_getevents io_destroy
    CreatePipe pipe pipe2 PeekNamedPipe`) },

  // --- registry (RegisterClass and friends are not registry calls: see the pattern below)
  { purpose: 'registry', test: w(`
    SHGetValue SHSetValue SHDeleteKey SHDeleteValue SHDeleteEmptyKey SHEnumKeyEx SHEnumValue SHQueryValueEx SHQueryInfoKey SHCopyKey SHRegGetPath SHRegSetPath SHRegGetValue SHRegGetUSValue SHRegSetUSValue SHRegOpenUSKey SHRegCloseUSKey SHRegGetBoolUSValue SHRegDuplicateHKey
    NtOpenKey NtOpenKeyEx NtCreateKey NtQueryKey NtEnumerateKey NtQueryValueKey NtEnumerateValueKey NtSetValueKey NtDeleteKey NtDeleteValueKey NtNotifyChangeKey RtlQueryRegistryValues RtlQueryRegistryValuesEx RtlWriteRegistryValue RtlCheckRegistryKey RtlOpenCurrentUser`) },

  // --- network
  { purpose: 'network', test: w(`ConnectEx DisconnectEx AcceptEx GetAcceptExSockaddrs TransmitFile TransmitPackets 
    socket socketpair bind listen accept accept4 connect send sendto sendmsg sendmmsg recv recvfrom recvmsg recvmmsg shutdown closesocket ioctlsocket setsockopt getsockopt getsockname getpeername
    getaddrinfo GetAddrInfo GetAddrInfoEx FreeAddrInfoEx FreeAddrInfo freeaddrinfo getnameinfo GetNameInfo gai_strerror gai_error gethostbyname gethostbyname2 gethostbyname_r gethostbyaddr gethostbyaddr_r gethostent getservbyname getservbyname_r getservbyport getservent setservent endservent getpeereid getprotobyname getprotobynumber getnetbyname h_errno __h_errno_location herror hstrerror
    getifaddrs freeifaddrs if_nametoindex if_indextoname if_nameindex if_freenameindex
    res_init res_query res_search res_ninit res_nquery __res_init __res_query __res_search __res_state dn_expand __dn_expand __dn_skipname ns_initparse ns_parserr rcmd rexec bindresvport
    URLDownloadToFile URLDownloadToCacheFile URLOpenBlockingStream URLOpenStream ObtainUserAgentString GetUrlCacheEntryInfo DeleteUrlCacheEntry
    GetAdaptersInfo GetAdaptersAddresses GetNetworkParams GetIfTable GetIfTable2 GetIfEntry GetIfEntry2 GetInterfaceInfo GetIpAddrTable GetIpForwardTable GetIpNetTable GetBestInterface GetBestInterfaceEx GetBestRoute GetBestRoute2 GetTcpTable GetTcpTable2 GetExtendedTcpTable GetUdpTable GetExtendedUdpTable SetTcpEntry NotifyAddrChange NotifyIpInterfaceChange NotifyRouteChange CancelMibChangeNotify2 FreeMibTable GetNumberOfInterfaces SendARP IcmpCreateFile IcmpSendEcho IcmpSendEcho2 IcmpCloseHandle Icmp6CreateFile
    NetShareEnum NetUseAdd NetUseDel NetUseEnum NetServerEnum NetServerGetInfo NetSessionEnum NetWkstaGetInfo DsGetDcName NetGetDCName
    getdomainname sethostname __b64_ntop __b64_pton`) },
  // Turn addresses and numbers into another form, or wait for sockets, pipes, files or timers alike. File formats use the first kind too.
  { purpose: 'network', weak: true, test: w('inet_addr inet_ntoa inet_aton inet_ntop inet_pton inet_network InetPton InetNtop htons htonl ntohs ntohl __WSAFDIsSet select pselect poll ppoll epoll_create epoll_create1 epoll_ctl epoll_wait epoll_pwait kqueue kevent kevent64 __fdelt_chk __fdelt_warn eventfd eventfd_read eventfd_write') },

  // --- windows & dialogs (most are found by library: USER32, GDI32, ...)
  { purpose: 'ui', test: w(`
    MessageBox MessageBoxEx MessageBoxIndirect MessageBoxTimeout MessageBeep CreateWindow CreateWindowEx DefWindowProc CallWindowProc ShowWindow UpdateWindow DestroyWindow RegisterClass RegisterClassEx UnregisterClass GetMessage PeekMessage DispatchMessage TranslateMessage TranslateAccelerator PostMessage SendMessage SendMessageTimeout SendNotifyMessage PostQuitMessage PostThreadMessage RegisterWindowMessage MsgWaitForMultipleObjects MsgWaitForMultipleObjectsEx
    DialogBoxParam DialogBoxIndirectParam CreateDialogParam EndDialog GetDlgItem GetDlgItemText SetDlgItemText LoadIcon LoadImage LoadCursor LoadBitmap LoadMenu LoadAccelerators SetWindowText GetWindowText SetWindowLong SetWindowLongPtr GetWindowLong GetWindowLongPtr SetWindowPos MoveWindow GetWindowRect GetClientRect GetSystemMetrics SystemParametersInfo SetTimer KillTimer
    SetForegroundWindow GetForegroundWindow FindWindow FindWindowEx EnumWindows IsWindow EnableWindow SetFocus GetFocus GetDC GetDCEx GetWindowDC ReleaseDC BeginPaint EndPaint InvalidateRect BitBlt StretchBlt CreateCompatibleDC CreateCompatibleBitmap DeleteObject DeleteDC SelectObject CreateFont CreateFontIndirect TextOut DrawText GetDeviceCaps
    OpenClipboard CloseClipboard GetClipboardData SetClipboardData EmptyClipboard IsClipboardFormatAvailable RegisterClipboardFormat AddClipboardFormatListener SetClipboardViewer GetAsyncKeyState GetKeyState GetKeyboardState SetWindowsHookEx UnhookWindowsHookEx CallNextHookEx RegisterHotKey RegisterRawInputDevices GetRawInputData SendInput keybd_event mouse_event GetCursorPos SetCursorPos SetCapture ReleaseCapture TrackPopupMenu AppendMenu CreatePopupMenu
    GetOpenFileName GetSaveFileName ChooseColor ChooseFont PrintDlg PrintDlgEx CommDlgExtendedError SHBrowseForFolder Shell_NotifyIcon DragAcceptFiles DragQueryFile DragFinish ExtractIcon ExtractIconEx SHAppBarMessage ShellAbout SetCurrentProcessExplicitAppUserModelID TaskDialog TaskDialogIndirect InitCommonControls InitCommonControlsEx
    GetUserObjectInformation GetProcessWindowStation GetThreadDesktop OpenDesktop OpenInputDesktop SwitchDesktop CreateDesktop GetWindowThreadProcessId PathToRegion SetProcessDPIAware SetProcessDpiAwareness SetProcessDpiAwarenessContext GetDpiForWindow GetDpiForMonitor NSApplicationMain NSBeep NSRunAlertPanel UIApplicationMain initscr endwin newterm cbreak nocbreak noecho echo keypad nodelay wgetch mvprintw waddstr waddnstr wrefresh wclear werase wmove start_color init_pair use_default_colors curs_set newwin delwin newpad prefresh stdscr`) },

  // The program's own texts, whether it shows them in a window or prints them.
  { purpose: 'text', test: w('LoadString') },

  // --- between programs
  { purpose: 'sharing', test: w(`
    CreateNamedPipe ConnectNamedPipe DisconnectNamedPipe WaitNamedPipe CallNamedPipe TransactNamedPipe SetNamedPipeHandleState GetNamedPipeHandleState GetNamedPipeInfo GetNamedPipeClientProcessId GetNamedPipeServerProcessId ImpersonateNamedPipeClient
    shmget shmat shmdt shmctl msgget msgsnd msgrcv msgctl mq_open mq_send mq_receive mq_close mq_unlink shm_open shm_unlink`) },

  // --- other programs
  { purpose: 'processes', test: w(`
    CreateProcess CreateProcessAsUser CreateProcessWithLogon CreateProcessWithToken CreateProcessInternal ShellExecute ShellExecuteEx WinExec NtCreateUserProcess NtCreateProcessEx NtTerminateProcess NtSuspendProcess NtResumeProcess
    CreateToolhelp32Snapshot Process32First Process32Next Thread32First Thread32Next Module32First Module32Next Heap32ListFirst EnumProcesses EnumProcessModules EnumProcessModulesEx GetModuleBaseName GetModuleFileNameEx GetProcessImageFileName
    ReadProcessMemory WriteProcessMemory CreateRemoteThread CreateRemoteThreadEx NtCreateThreadEx NtReadVirtualMemory NtWriteVirtualMemory VirtualAllocEx VirtualFreeEx VirtualProtectEx VirtualQueryEx NtUnmapViewOfSectionEx
    CreateJobObject OpenJobObject AssignProcessToJobObject SetInformationJobObject QueryInformationJobObject TerminateJobObject IsProcessInJob InitializeProcThreadAttributeList UpdateProcThreadAttribute DeleteProcThreadAttributeList
    OpenSCManager CreateService OpenService StartService ControlService ControlServiceEx DeleteService QueryServiceStatus QueryServiceStatusEx QueryServiceConfig QueryServiceConfig2 ChangeServiceConfig ChangeServiceConfig2 RegisterServiceCtrlHandler RegisterServiceCtrlHandlerEx SetServiceStatus StartServiceCtrlDispatcher CloseServiceHandle EnumServicesStatus EnumServicesStatusEx EnumDependentServices NotifyServiceStatusChange SetServiceObjectSecurity QueryServiceObjectSecurity
    ExitWindowsEx InitiateSystemShutdown InitiateSystemShutdownEx InitiateShutdown LockWorkStation AttachThreadInput WaitForInputIdle GetShellWindow
    fork vfork forkpty __register_atfork pthread_atfork execl execlp execle execv execve execvp execvpe execvP execveat fexecve posix_spawn posix_spawnp system wsystem popen wpopen pclose spawnl spawnle spawnlp spawnlpe spawnv spawnve spawnvp spawnvpe wspawnl wspawnle wspawnlp wspawnv wspawnve wspawnvp wspawnvpe wexecl wexecv wexecvp cwait
    wait waitpid wait3 wait4 waitid kill killpg ptrace clone unshare setns process_vm_readv process_vm_writev proc_pidinfo proc_pidpath proc_name proc_listpids proc_listallpids task_for_pid
    launch_activate_socket SMJobBless SMAppService`) },

  // Ask about a process, very often their own; threads libraries and start-up code do this too.
  { purpose: 'processes', weak: true, test: w(`
    OpenProcess NtOpenProcess QueryFullProcessImageName GetExitCodeProcess GetProcessId GetProcessIdOfThread GetPriorityClass SetPriorityClass GetProcessAffinityMask SetProcessAffinityMask GetProcessTimes GetProcessIoCounters GetProcessMemoryInfo GetProcessHandleCount GetProcessVersion GetProcessWorkingSetSize GetProcessWorkingSetSizeEx SetProcessWorkingSetSize SetProcessWorkingSetSizeEx EmptyWorkingSet
    SetProcessShutdownParameters SetProcessMitigationPolicy GetProcessMitigationPolicy SetProcessPriorityBoost GetProcessPriorityBoost SetProcessInformation GetProcessInformation ProcessIdToSessionId WTSGetActiveConsoleSessionId IsWow64Process IsWow64Process2 NtQueryInformationProcess NtSetInformationProcess QueryProcessCycleTime
    getpid getppid getpgid getpgrp setpgid setpgrp getsid setsid nice getpriority setpriority sched_setscheduler sched_getscheduler sched_setparam sched_getparam prctl syscall`) },

  // --- threads & locks
  { purpose: 'threads', test: w(`
    CreateThread ExitThread TerminateThread ResumeThread SuspendThread OpenThread GetCurrentThread GetThreadId GetExitCodeThread SetThreadPriority GetThreadPriority SetThreadPriorityBoost SetThreadDescription GetThreadDescription SetThreadAffinityMask SetThreadIdealProcessor SetThreadGroupAffinity GetThreadGroupAffinity GetThreadContext SetThreadContext GetThreadTimes QueryThreadCycleTime QueryIdleProcessorCycleTime SetThreadStackGuarantee GetCurrentThreadStackLimits SetThreadExecutionState SetThreadInformation SwitchToThread QueueUserAPC QueueUserWorkItem GetCurrentProcessorNumber GetCurrentProcessorNumberEx NtQueryInformationThread NtSetInformationThread
    WaitForSingleObject WaitForSingleObjectEx WaitForMultipleObjects WaitForMultipleObjectsEx SignalObjectAndWait NtWaitForSingleObject CreateMutex CreateMutexEx OpenMutex ReleaseMutex CreateEvent CreateEventEx OpenEvent SetEvent ResetEvent PulseEvent CreateSemaphore CreateSemaphoreEx OpenSemaphore ReleaseSemaphore
    InitializeCriticalSection InitializeCriticalSectionAndSpinCount InitializeCriticalSectionEx EnterCriticalSection LeaveCriticalSection TryEnterCriticalSection DeleteCriticalSection SetCriticalSectionSpinCount RtlInitializeCriticalSection RtlEnterCriticalSection RtlLeaveCriticalSection RtlTryEnterCriticalSection RtlDeleteCriticalSection InitializeSRWLock RtlInitializeSRWLock RtlAcquireSRWLockExclusive RtlReleaseSRWLockExclusive
    InitializeConditionVariable SleepConditionVariableCS SleepConditionVariableSRW WakeConditionVariable WakeAllConditionVariable InitOnceInitialize InitOnceExecuteOnce InitOnceBeginInitialize InitOnceComplete InitializeSynchronizationBarrier EnterSynchronizationBarrier DeleteSynchronizationBarrier WaitOnAddress WakeByAddressSingle WakeByAddressAll
    TlsAlloc TlsFree TlsSetValue FlsAlloc FlsFree FlsGetValue FlsSetValue InterlockedPushEntrySList InterlockedPopEntrySList InterlockedFlushSList InterlockedPushListSList QueryDepthSList
    RegisterWaitForSingleObject UnregisterWait UnregisterWaitEx CreateTimerQueue CreateTimerQueueTimer ChangeTimerQueueTimer DeleteTimerQueue DeleteTimerQueueEx DeleteTimerQueueTimer CreateFiber CreateFiberEx SwitchToFiber DeleteFiber ConvertThreadToFiber ConvertThreadToFiberEx ConvertFiberToThread IsThreadAFiber AvSetMmThreadCharacteristics AvRevertMmThreadCharacteristics AvSetMmThreadPriority
    beginthread beginthreadex endthread endthreadex sched_yield sched_getcpu sched_getaffinity sched_setaffinity gettid getthrid futex __ulock_wait __ulock_wake thr_self membarrier set_robust_list os_unfair_lock_lock os_unfair_lock_unlock os_unfair_lock_trylock OSSpinLockLock OSSpinLockUnlock objc_sync_enter objc_sync_exit`) },

  // --- memory
  { purpose: 'memory', test: w(`
    malloc calloc realloc free reallocf reallocarray recallocarray recalloc cfree aligned_alloc aligned_malloc aligned_free aligned_realloc aligned_recalloc aligned_offset_malloc posix_memalign memalign valloc pvalloc malloc_usable_size malloc_size malloc_good_size malloc_trim mallopt mallinfo mallinfo2 msize expand heapchk heapmin heapwalk malloc_default_zone malloc_create_zone malloc_zone_malloc malloc_zone_free malloc_zone_realloc malloc_base free_base calloc_base realloc_base
    HeapAlloc HeapFree HeapReAlloc HeapSize HeapCreate HeapDestroy HeapValidate HeapCompact HeapLock HeapUnlock HeapWalk HeapQueryInformation GetProcessHeaps RtlAllocateHeap RtlFreeHeap RtlReAllocateHeap RtlSizeHeap RtlCreateHeap RtlDestroyHeap VirtualAlloc VirtualAlloc2 VirtualAllocExNuma VirtualFree VirtualLock VirtualUnlock PrefetchVirtualMemory DiscardVirtualMemory OfferVirtualMemory ReclaimVirtualMemory GetLargePageMinimum NtAllocateVirtualMemory NtFreeVirtualMemory NtProtectVirtualMemory NtQueryVirtualMemory
    LocalAlloc LocalFree LocalReAlloc LocalLock LocalUnlock LocalSize LocalHandle GlobalAlloc GlobalFree GlobalReAlloc GlobalLock GlobalUnlock GlobalSize GlobalHandle GlobalFlags CoTaskMemAlloc CoTaskMemFree CoTaskMemRealloc CoGetMalloc SHGetMalloc SHAlloc SHFree ILFree IsBadReadPtr IsBadWritePtr IsBadCodePtr IsBadStringPtr
    mmap munmap mremap mprotect madvise posix_madvise mlock mlock2 munlock mlockall munlockall msync mincore brk sbrk memfd_create vm_allocate vm_deallocate vm_protect vm_remap mach_vm_allocate mach_vm_deallocate mach_vm_protect mach_vm_remap sys_icache_invalidate sys_dcache_flush FlushInstructionCache pthread_jit_write_protect_np
    memcpy memmove memset memcmp memchr memrchr rawmemchr memmem mempcpy memccpy memicmp memicmp_l bzero bcopy bcmp explicit_bzero explicit_memset memset_explicit memset_s memcpy_s memmove_s memset_pattern4 memset_pattern8 memset_pattern16 timingsafe_bcmp timingsafe_memcmp swab wmemcpy wmemmove wmemset wmemcmp wmemchr wmempcpy wmemcpy_s wmemmove_s
    RtlMoveMemory RtlCopyMemory RtlZeroMemory RtlFillMemory RtlCompareMemory RtlSecureZeroMemory`) },

  // --- encryption, hashing, signatures, secure random
  { purpose: 'crypto', test: w('WinVerifyTrust WinVerifyTrustEx WTHelperProvDataFromStateData WTHelperGetProvSignerFromChain ImageGetDigestStream AcquireCredentialsHandle InitializeSecurityContext AcceptSecurityContext EncryptMessage DecryptMessage MakeSignature VerifySignature MD4Init MD4Update MD4Final MD5Init MD5Update MD5Final A_SHAInit A_SHAUpdate A_SHAFinal CCCrypt CCCryptorCreate CCCryptorUpdate CCCryptorFinal CCCryptorRelease CCHmac CCHmacInit CCHmacUpdate CCHmacFinal CCKeyDerivationPBKDF crypt crypt_r') },
  // Language runtimes use these to seed hash tables, so alone they don't show encryption.
  { purpose: 'crypto', weak: true, test: w('SystemFunction036 RtlGenRandom ProcessPrng BCryptGenRandom CryptGenRandom rand_s getrandom getentropy arc4random arc4random_buf arc4random_uniform CCRandomGenerateBytes SecRandomCopyBytes') },

  // --- time & waiting
  { purpose: 'time', test: w(`
    GetSystemTime GetLocalTime SetSystemTime SetLocalTime GetSystemTimePreciseAsFileTime GetSystemTimes GetSystemTimeAdjustment FileTimeToSystemTime SystemTimeToFileTime FileTimeToLocalFileTime LocalFileTimeToFileTime CompareFileTime FileTimeToDosDateTime DosDateTimeToFileTime SystemTimeToVariantTime VariantTimeToSystemTime
    GetTickCount QueryPerformanceFrequency QueryInterruptTime QueryInterruptTimePrecise QueryUnbiasedInterruptTime QueryUnbiasedInterruptTimePrecise NtQuerySystemTime NtQueryPerformanceCounter RtlTimeToSecondsSince1970 RtlSecondsSince1970ToTime GetTimeZoneInformation GetTimeZoneInformationForYear GetDynamicTimeZoneInformation SetTimeZoneInformation SystemTimeToTzSpecificLocalTime SystemTimeToTzSpecificLocalTimeEx TzSpecificLocalTimeToSystemTime EnumDynamicTimeZoneInformation
    GetDateFormat GetDateFormatEx GetTimeFormat GetTimeFormatEx timeGetTime timeGetDevCaps timeBeginPeriod timeEndPeriod timeSetEvent timeKillEvent Sleep SleepEx NtDelayExecution CreateWaitableTimer CreateWaitableTimerEx OpenWaitableTimer SetWaitableTimer SetWaitableTimerEx CancelWaitableTimer
    time ftime clock clock_gettime clock_getres clock_settime clock_gettime_nsec_np clock_getcpuclockid clock_nanosleep gettimeofday settimeofday adjtime adjtimex stime localtime localtime_r gmtime gmtime_r mktime mkgmtime timegm timelocal difftime asctime asctime_r wasctime ctime ctime_r wctime strftime wcsftime strptime strdate wstrdate strtime wstrtime getdate timespec_get tzset timezone daylight tzname get_timezone get_daylight get_tzname get_dstbias dstbias __p__timezone __p__daylight __p__tzname __p__dstbias
    sleep usleep nanosleep nanosleep_np pause alarm ualarm setitimer getitimer timer_create timer_settime timer_gettime timer_delete timer_getoverrun timerfd_create timerfd_settime timerfd_gettime times mach_absolute_time mach_continuous_time mach_approximate_time mach_timebase_info mach_wait_until`) },

  // --- text, numbers, sorting (most C string functions are found by pattern)
  { purpose: 'text', test: w(`
    MultiByteToWideChar WideCharToMultiByte CompareString CompareStringEx CompareStringOrdinal FindStringOrdinal FindNLSString FindNLSStringEx LCMapString LCMapStringEx FoldString GetStringType GetStringTypeEx NormalizeString IsNormalizedString IdnToAscii IdnToUnicode CharUpper CharUpperBuff CharLower CharLowerBuff CharNext CharPrev CharNextEx CharPrevEx CharToOem CharToOemBuff OemToChar OemToCharBuff IsCharAlpha IsCharAlphaNumeric IsCharUpper IsCharLower IsDBCSLeadByte IsDBCSLeadByteEx IsTextUnicode
    GetACP GetOEMCP GetCPInfo GetCPInfoEx IsValidCodePage EnumSystemCodePages GetLocaleInfo GetLocaleInfoEx SetLocaleInfo GetUserDefaultLCID GetSystemDefaultLCID GetUserDefaultLangID GetSystemDefaultLangID GetUserDefaultUILanguage GetSystemDefaultUILanguage GetUserDefaultLocaleName GetSystemDefaultLocaleName GetThreadLocale SetThreadLocale GetThreadUILanguage SetThreadUILanguage GetUserPreferredUILanguages GetThreadPreferredUILanguages SetThreadPreferredUILanguages GetProcessPreferredUILanguages LCIDToLocaleName LocaleNameToLCID ResolveLocaleName IsValidLocale IsValidLocaleName EnumSystemLocales EnumSystemLocalesEx EnumCalendarInfo GetGeoInfo GetGeoInfoEx GetUserGeoID SetUserGeoID GetNumberFormat GetNumberFormatEx GetCurrencyFormat GetCurrencyFormatEx ConvertDefaultLocale VerLanguageName
    lstrlen lstrcpy lstrcpyn lstrcat lstrcmp lstrcmpi wsprintf wvsprintf wnsprintf wvnsprintf RtlInitUnicodeString RtlInitUnicodeStringEx RtlInitAnsiString RtlInitString RtlFreeUnicodeString RtlFreeAnsiString RtlUnicodeStringToAnsiString RtlAnsiStringToUnicodeString RtlUnicodeToMultiByteN RtlMultiByteToUnicodeN RtlUnicodeToUTF8N RtlUTF8ToUnicodeN RtlCompareUnicodeString RtlEqualUnicodeString RtlPrefixUnicodeString RtlCopyUnicodeString RtlAppendUnicodeToString RtlAppendUnicodeStringToString RtlUpcaseUnicodeChar RtlUpcaseUnicodeString RtlUnicodeStringToInteger RtlIntegerToUnicodeString RtlStringFromGUID RtlGUIDFromString RtlHashUnicodeString
    atoi atol atoll atof atoi64 atodbl atoflt wtoi wtol wtoll wtof wtoi64 itoa ltoa ultoa lltoa ulltoa i64toa ui64toa itow ltow ultow i64tow ui64tow ecvt fcvt gcvt a64l l64a __isinfl
    sprintf snprintf vsprintf vsnprintf swprintf vswprintf snwprintf vsnwprintf scprintf vscprintf vscwprintf scwprintf snprintf_c sscanf vsscanf swscanf vswscanf asprintf vasprintf aswprintf dprintf vdprintf __stdio_common_vsprintf __stdio_common_vswprintf __stdio_common_vsprintf_s __stdio_common_vswprintf_s __stdio_common_vsnprintf_s __stdio_common_vsnwprintf_s __stdio_common_vsprintf_p __stdio_common_vsscanf __stdio_common_vswscanf
    setlocale wsetlocale localeconv nl_langinfo nl_langinfo_l newlocale uselocale duplocale freelocale create_locale wcreate_locale free_locale get_current_locale ___lc_codepage_func ___lc_locale_name_func ___lc_collate_cp_func ___mb_cur_max_func ___mb_cur_max_l_func __pctype_func __pwctype_func mb_cur_max __p___mb_cur_max __mb_cur_max __locale_mb_cur_max __locale_ctype_ptr __locale_ctype_ptr_l __ctype_b_loc __ctype_tolower_loc __ctype_toupper_loc __ctype_get_mb_cur_max __ctype_b _ctype_ _pctype _wctype __maskrune __runetype __tolower __toupper ___maskrune ___runetype ___tolower ___toupper _DefaultRuneLocale _CurrentRuneLocale __istype __isctype isctype isctype_l iswctype towctrans wctrans wctype
    toascii isascii tolower toupper towlower towupper btowc wctob wctomb wcrtomb mbtowc mblen mbrlen mbsinit mbrtowc mbrtoc16 mbrtoc32 c16rtomb c32rtomb wcwidth wcswidth ismbblead ismbbtrail ismbcdigit ismbcspace setmbcp getmbcp
    qsort qsort_r qsort_s qsort_b bsearch bsearch_s lfind lsearch hsearch hcreate hdestroy tsearch tfind tdelete twalk tdestroy insque remque heapsort mergesort radixsort iconv iconv_open iconv_close iconvctl regcomp regexec regerror regfree fnmatch wordexp wordfree rpmatch strfmon ffs ffsl ffsll gettext dgettext dcgettext ngettext dngettext bindtextdomain bind_textdomain_codeset textdomain
    libintl_gettext libintl_dgettext libintl_dcgettext libintl_ngettext libintl_dngettext libintl_dcngettext libintl_bindtextdomain libintl_bind_textdomain_codeset libintl_textdomain libintl_setlocale libintl_printf libintl_fprintf libintl_sprintf libintl_snprintf libintl_vprintf libintl_vfprintf libintl_vsnprintf libintl_vasprintf libintl_asprintf _nl_msg_cat_cntr
    wfdtoa __dtoa __freedtoa strsep stpcpy stpncpy index rindex sig2str str2sig ByteSwap byteswap_ushort byteswap_ulong byteswap_uint64 rotl rotr rotl64 rotr64 lrotl lrotr`) },

  // --- maths that a pattern can't tell from words
  { purpose: 'math', test: w('rand srand random srandom initstate setstate random_r srandom_r initstate_r setstate_r drand48 erand48 lrand48 nrand48 mrand48 jrand48 srand48 seed48 lcong48 abs labs llabs imaxabs div ldiv lldiv imaxdiv abs64 MulDiv nan nanf nanl fegetround fesetround fegetenv fesetenv feholdexcept feupdateenv feclearexcept feraiseexcept fetestexcept fedisableexcept feenableexcept fegetexcept signgam __signgam dclass fdclass ldclass dsign fdsign ldsign dtest fdtest ldtest dpcomp fdpcomp CIpow CIexp CIlog CIlog10 CIsqrt CIsin CIcos CItan CIatan CIatan2 CIacos CIasin CIfmod ftol ftol2 ftol2_sse dtoui3 dtol3 dtoul3 ltod3 ultod3 isnan isnanf isnanl isinf isinff isinfl finite finitef finitel fpclass fpclassf __fpclassify __fpclassifyd __fpclassifyf __fpclassifyl __isnan __isnanf __isnanl __isinf __isinff __isinfd __isnand __finite __finitef __finitel __signbit __signbitf __signbitl __signbitd __exp10 __exp10f __sincos_stret __sincosf_stret __sincospi_stret __cospi __sinpi __tanpi') },

  // --- console
  { purpose: 'console', test: w(`
    printf vprintf wprintf vwprintf printf_s wprintf_s puts putchar putwchar _putws getchar getwchar gets gets_s getws scanf vscanf wscanf scanf_s __stdio_common_vprintf cprintf cwprintf cputs cputws cgets getch getche getwch putch putwch ungetch kbhit getpass getpass_r readpassphrase
    GetStdHandle SetStdHandle WriteConsole ReadConsole GetConsoleMode SetConsoleMode GetConsoleScreenBufferInfo GetConsoleScreenBufferInfoEx SetConsoleScreenBufferInfoEx SetConsoleScreenBufferSize SetConsoleTextAttribute SetConsoleWindowInfo GetLargestConsoleWindowSize SetConsoleCursorPosition GetConsoleCursorInfo SetConsoleCursorInfo FillConsoleOutputCharacter FillConsoleOutputAttribute ReadConsoleOutput WriteConsoleOutput ReadConsoleOutputCharacter WriteConsoleOutputCharacter WriteConsoleOutputAttribute ScrollConsoleScreenBuffer CreateConsoleScreenBuffer SetConsoleActiveScreenBuffer PeekConsoleInput ReadConsoleInput WriteConsoleInput GetNumberOfConsoleInputEvents FlushConsoleInputBuffer SetConsoleCtrlHandler GenerateConsoleCtrlEvent AllocConsole FreeConsole AttachConsole GetConsoleWindow GetConsoleTitle SetConsoleTitle GetConsoleCP SetConsoleCP GetConsoleOutputCP SetConsoleOutputCP GetConsoleProcessList GetCurrentConsoleFont GetCurrentConsoleFontEx SetCurrentConsoleFontEx GetConsoleFontSize CreatePseudoConsole ResizePseudoConsole ClosePseudoConsole
    isatty ttyname ttyname_r ctermid tcgetattr tcsetattr tcflush tcdrain tcflow tcsendbreak cfmakeraw cfgetispeed cfgetospeed cfsetispeed cfsetospeed cfsetspeed tcgetpgrp tcsetpgrp tcgetsid tcgetwinsize tcsetwinsize openpty posix_openpt grantpt unlockpt ptsname ptsname_r login_tty tgetent tgetnum tgetflag tgetstr tputs tgoto tparm tigetstr tigetnum tigetflag setupterm del_curterm set_curterm cur_term putp BC PC UP ospeed readline add_history rl_bind_key rl_insert_text rl_line_buffer using_history read_history write_history el_init el_gets`) },
  { purpose: 'console', weak: true, test: w('__iob_func __acrt_iob_func stdin stdout stderr __stdinp __stdoutp __stderrp _iob __iob __sF') },

  // --- loading code and built-in resources
  { purpose: 'loading', test: w(`
    LoadLibrary LoadLibraryEx LoadPackagedLibrary LoadModule FreeLibrary FreeLibraryAndExitThread FreeLibraryWhenCallbackReturns GetModuleFileName GetModuleInformation SetDllDirectory GetDllDirectory AddDllDirectory RemoveDllDirectory SetDefaultDllDirectories LdrLoadDll LdrUnloadDll LdrGetProcedureAddress LdrGetDllHandle LdrGetDllHandleEx LdrAddRefDll LdrDisableThreadCalloutsForDll RtlImageNtHeader RtlImageDirectoryEntryToData ImageNtHeader ImageDirectoryEntryToData ImageDirectoryEntryToDataEx ImageRvaToVa MapAndLoad UnMapAndLoad
    FindResource FindResourceEx LoadResource LockResource SizeofResource FreeResource EnumResourceNames EnumResourceNamesEx EnumResourceTypes EnumResourceLanguages BeginUpdateResource UpdateResource EndUpdateResource CreateActCtx ActivateActCtx DeactivateActCtx ReleaseActCtx QueryActCtx FindActCtxSectionString GetCurrentActCtx
    dlopen dlmopen dlsym dlvsym dlclose dlerror dladdr dladdr1 dlinfo dl_iterate_phdr dlfcn dlopen_preflight _dyld_image_count _dyld_get_image_name _dyld_get_image_header _dyld_get_image_vmaddr_slide _dyld_register_func_for_add_image _dyld_register_func_for_remove_image NSGetExecutablePath _NSGetExecutablePath NSLookupSymbolInImage NSAddressOfSymbol NSVersionOfRunTimeLibrary getsectiondata getsectbyname getsegmentdata CFBundleGetFunctionPointerForName CFBundleLoadExecutable g_module_open g_module_symbol g_module_close lt_dlopen lt_dlsym lt_dlinit getdllprocaddr loaddll unloaddll`) },

  // --- errors, crashes, signals
  { purpose: 'errors', test: w(`
    GetLastError SetLastError FormatMessage SetErrorMode GetErrorMode SetThreadErrorMode GetThreadErrorMode RaiseException RaiseFailFastException FatalAppExit FatalExit RtlRaiseException RtlRaiseStatus RtlNtStatusToDosError RtlSetLastWin32Error RtlGetLastWin32Error RtlGetLastNtStatus RtlFailFast RtlReportException RtlReportFatalFailure AddVectoredExceptionHandler RemoveVectoredExceptionHandler AddVectoredContinueHandler RemoveVectoredContinueHandler RtlAddVectoredExceptionHandler SetProcessDEPPolicy
    CaptureStackBackTrace RtlCaptureStackBackTrace DebugBreak DebugBreakProcess OutputDebugString DbgPrint DbgPrintEx CheckRemoteDebuggerPresent DebugActiveProcess DebugActiveProcessStop DebugSetProcessKillOnExit WaitForDebugEvent WaitForDebugEventEx ContinueDebugEvent MiniDumpWriteDump MiniDumpReadDumpStream StackWalk StackWalkEx UnDecorateSymbolName
    WerReportCreate WerReportSubmit WerReportAddFile WerReportAddDump WerReportSetParameter WerReportCloseHandle WerSetFlags WerGetFlags WerRegisterFile WerRegisterMemoryBlock WerAddExcludedApplication RegisterApplicationRecoveryCallback RtlInitializeExceptionChain CrtDbgReport CrtDbgReportW CrtSetDbgFlag CrtSetReportMode CrtSetReportFile set_error_mode set_abort_behavior set_se_translator set_terminate get_terminate set_unexpected set_purecall_handler get_purecall_handler matherr resetstkoflw
    errno __errno __errno_location __error doserrno set_errno get_errno set_doserrno get_doserrno __doserrno dosmaperr strerror strerror_r __xpg_strerror_r strerror_s __strerror wcserror __wcserror sys_errlist sys_nerr __sys_errlist __sys_nerr perror wperror abort assert _assert wassert __assert __assert_c99 __assert_fail __assert_rtn __assert_func __assert_perror_fail __eprintf err errx warn warnx verr verrx vwarn vwarnx errc warnc error error_at_line error_message_count error_one_per_line error_print_progname
    backtrace backtrace_symbols backtrace_symbols_fd signal sigaction sigemptyset sigfillset sigaddset sigdelset sigismember sigprocmask sigaltstack siginterrupt sigsuspend sigpending sigwait sigwaitinfo sigtimedwait sigqueue sigreturn signalfd sigsetmask sigblock sigpause sigset sighold sigrelse sigignore bsd_signal sysv_signal __sysv_signal raise psignal psiginfo strsignal sys_siglist sys_signame setjmp longjmp _setjmp _longjmp setjmpex sigsetjmp __sigsetjmp siglongjmp __longjmp_chk
    objc_exception_throw objc_exception_rethrow objc_begin_catch objc_end_catch objc_terminate objc_setUncaughtExceptionHandler NSSetUncaughtExceptionHandler`) },

  // --- about this computer
  { purpose: 'system', test: w(`
    GetSystemInfo GetNativeSystemInfo GetVersion GetVersionEx VerifyVersionInfo VerSetConditionMask RtlGetVersion RtlGetNtVersionNumbers RtlVerifyVersionInfo RtlIsMultiSessionSku GetProductInfo GetComputerName GetComputerNameEx SetComputerName SetComputerNameEx DnsHostnameToComputerName GlobalMemoryStatus GlobalMemoryStatusEx GetPhysicallyInstalledSystemMemory GetPerformanceInfo CreateMemoryResourceNotification QueryMemoryResourceNotification GetSystemPowerStatus GetSystemFirmwareTable EnumSystemFirmwareTables GetFirmwareEnvironmentVariable GetFirmwareType GetLogicalProcessorInformation GetLogicalProcessorInformationEx GetActiveProcessorCount GetActiveProcessorGroupCount GetMaximumProcessorCount GetMaximumProcessorGroupCount GetNumaHighestNodeNumber GetNumaNodeProcessorMask GetNumaNodeProcessorMaskEx GetNumaProcessorNode GetNumaAvailableMemoryNode GetSystemCpuSetInformation GetSystemRegistryQuota NtQuerySystemInformation NtSetSystemInformation NtPowerInformation CallNtPowerInformation GetCurrentPackageFullName GetCurrentPackageId GetCurrentPackageFamilyName GetCurrentPackagePath GetPackageFullName PackageFamilyNameFromFullName GetApplicationUserModelId IsOS GetCurrentHwProfile
    GetEnvironmentVariable SetEnvironmentVariable GetEnvironmentStrings FreeEnvironmentStrings SetEnvironmentStrings ExpandEnvironmentStrings ExpandEnvironmentStringsForUser CreateEnvironmentBlock DestroyEnvironmentBlock getenv wgetenv getenv_s wgetenv_s dupenv_s wdupenv_s secure_getenv setenv unsetenv putenv wputenv putenv_s wputenv_s clearenv environ _environ __environ wenviron __p__environ __p__wenviron __wenviron
    uname uname_x sysconf confstr sysinfo getpagesize getpagesizes get_nprocs get_nprocs_conf get_phys_pages get_avphys_pages gethostname gethostid sysctl sysctlbyname sysctlnametomib __sysctl getrlimit setrlimit prlimit getrusage getloadavg getauxval elf_aux_info getdtablesize ulimit host_info host_statistics host_statistics64 host_page_size mach_host_self mach_task_self mach_task_self_ task_info thread_info host_processor_info gestalt Gestalt gnu_get_libc_version __cpu_model __cpuid cpu_features_get __libc_alloca_cutoff getttyent iopl ioperm`) },

  // --- users & permissions
  { purpose: 'security', test: w(`
    OpenProcessToken OpenThreadToken GetTokenInformation SetTokenInformation AdjustTokenPrivileges AdjustTokenGroups PrivilegeCheck LookupPrivilegeValue LookupPrivilegeName LookupPrivilegeDisplayName LookupAccountSid LookupAccountName LookupAccountSidLocal DuplicateToken DuplicateTokenEx CreateRestrictedToken SetThreadToken ImpersonateLoggedOnUser ImpersonateSelf ImpersonateAnonymousToken RevertToSelf LogonUser LogonUserEx CheckTokenMembership CheckTokenMembershipEx CheckTokenCapability NtOpenProcessToken NtOpenProcessTokenEx NtOpenThreadToken NtOpenThreadTokenEx NtQueryInformationToken NtSetInformationToken NtAdjustPrivilegesToken NtDuplicateToken RtlAdjustPrivilege RtlAcquirePrivilege RtlReleasePrivilege
    AllocateAndInitializeSid FreeSid EqualSid EqualPrefixSid EqualDomainSid CopySid IsValidSid InitializeSid GetLengthSid GetSidLengthRequired GetSidSubAuthority GetSidSubAuthorityCount GetSidIdentifierAuthority CreateWellKnownSid IsWellKnownSid GetWindowsAccountDomainSid ConvertSidToStringSid ConvertStringSidToSid DeriveCapabilitySidsFromName DeriveAppContainerSidFromAppContainerName RtlLengthSid RtlEqualSid RtlCopySid RtlFreeSid RtlValidSid RtlAllocateAndInitializeSid RtlInitializeSid RtlSubAuthoritySid RtlSubAuthorityCountSid RtlLengthRequiredSid RtlConvertSidToUnicodeString RtlCreateServiceSid
    InitializeSecurityDescriptor IsValidSecurityDescriptor GetSecurityDescriptorLength GetSecurityDescriptorDacl SetSecurityDescriptorDacl GetSecurityDescriptorSacl SetSecurityDescriptorSacl GetSecurityDescriptorOwner SetSecurityDescriptorOwner GetSecurityDescriptorGroup SetSecurityDescriptorGroup GetSecurityDescriptorControl SetSecurityDescriptorControl MakeAbsoluteSD MakeSelfRelativeSD ConvertStringSecurityDescriptorToSecurityDescriptor ConvertSecurityDescriptorToStringSecurityDescriptor CreatePrivateObjectSecurity CreatePrivateObjectSecurityEx DestroyPrivateObjectSecurity RtlCreateSecurityDescriptor RtlSetDaclSecurityDescriptor RtlSetOwnerSecurityDescriptor RtlSetGroupSecurityDescriptor RtlSetSaclSecurityDescriptor RtlAbsoluteToSelfRelativeSD RtlLengthSecurityDescriptor RtlValidSecurityDescriptor RtlGetDaclSecurityDescriptor RtlGetOwnerSecurityDescriptor
    InitializeAcl IsValidAcl AddAce GetAce DeleteAce FindFirstFreeAce GetAclInformation AddAccessAllowedAce AddAccessAllowedAceEx AddAccessDeniedAce AddAccessDeniedAceEx AddAuditAccessAce AddAuditAccessAceEx AddMandatoryAce AddResourceAttributeAce SetEntriesInAcl GetExplicitEntriesFromAcl GetEffectiveRightsFromAcl BuildExplicitAccessWithName BuildTrusteeWithSid BuildTrusteeWithName GetNamedSecurityInfo SetNamedSecurityInfo GetSecurityInfo SetSecurityInfo GetFileSecurity SetFileSecurity GetKernelObjectSecurity SetKernelObjectSecurity GetUserObjectSecurity SetUserObjectSecurity AccessCheck AccessCheckByType AreAllAccessesGranted MapGenericMask NtAccessCheck NtSetSecurityObject NtQuerySecurityObject TreeSetNamedSecurityInfo TreeResetNamedSecurityInfo RtlCreateAcl RtlAddAce RtlAddAccessAllowedAce RtlAddAccessAllowedAceEx RtlGetAce RtlAddMandatoryAce RtlSelfRelativeToAbsoluteSD
    GetUserName GetUserNameEx TranslateName LoadUserProfile UnloadUserProfile GetProfileType NetUserGetInfo NetUserEnum NetUserAdd NetUserDel NetUserSetInfo NetUserGetLocalGroups NetLocalGroupGetMembers NetLocalGroupAddMembers NetApiBufferFree NetApiBufferAllocate NetGetJoinInformation LsaOpenPolicy LsaClose LsaFreeMemory LsaNtStatusToWinError LsaQueryInformationPolicy LsaLookupNames2 LsaLookupSids LsaAddAccountRights LsaEnumerateAccountRights LsaConnectUntrusted LsaRegisterLogonProcess LsaLogonUser LsaDeregisterLogonProcess LsaCallAuthenticationPackage LsaLookupAuthenticationPackage LsaFreeReturnBuffer LsaEnumerateLogonSessions LsaGetLogonSessionData
    CredRead CredWrite CredDelete CredEnumerate CredFree CredUnPackAuthenticationBuffer CredPackAuthenticationBuffer CredUIPromptForCredentials CredUIPromptForWindowsCredentials CredUIParseUserName WTSQuerySessionInformation WTSEnumerateSessions WTSEnumerateSessionsEx WTSFreeMemory WTSFreeMemoryEx WTSQueryUserToken WTSRegisterSessionNotification WTSUnRegisterSessionNotification
    getuid geteuid getgid getegid setuid seteuid setgid setegid setreuid setregid setresuid setresgid getresuid getresgid setfsuid setfsgid getgroups setgroups initgroups getgrouplist group_member issetugid getpwnam getpwnam_r getpwuid getpwuid_r getpwent getpwent_r setpwent setpassent endpwent getgrnam getgrnam_r getgrgid getgrgid_r getgrent setgrent endgrent getspnam endspent getlogin getlogin_r setlogin cuserid getutent getutxent setutxent endutxent getutxline getutxid utmpxname updwtmpx pututxline login logout logwtmp innetgr user_from_uid group_from_gid
    pam_start pam_end pam_authenticate pam_acct_mgmt pam_setcred pam_open_session pam_close_session cap_get_proc cap_set_proc cap_get_flag cap_set_flag cap_free capget capset seccomp seccomp_init seccomp_load seccomp_rule_add sandbox_init sandbox_check AuthorizationCreate AuthorizationCopyRights AuthorizationExecuteWithPrivileges AuthorizationFree getfilecon setfilecon is_selinux_enabled`) },

  // --- COM, WinRT, RPC, Objective-C, D-Bus
  { purpose: 'components', test: w('CreateBindCtx MkParseDisplayName GetRunningObjectTable CreateFileMoniker CreateItemMoniker GetActiveObject RegisterActiveObject RevokeActiveObject LoadTypeLib LoadTypeLibEx LoadRegTypeLib RegisterTypeLib UnRegisterTypeLib QueryPathOfRegTypeLib DispGetIDsOfNames DispInvoke CreateStdDispatch CreateDispTypeInfo CreateErrorInfo GetErrorInfo SetErrorInfo CLSIDFromString CLSIDFromStringEx CLSIDFromProgID CLSIDFromProgIDEx ProgIDFromCLSID StringFromCLSID StringFromIID StringFromGUID2 IIDFromString CreateStreamOnHGlobal GetHGlobalFromStream PropVariantClear PropVariantCopy PropVariantChangeType FreePropVariantArray PSCreateMemoryPropertyStore PSGetPropertyDescription PSPropertyKeyFromString InitPropVariantFromStringVector RegisterDragDrop RevokeDragDrop DoDragDrop ReleaseStgMedium StgCreateDocfile StgOpenStorage StgCreateStorageEx StgOpenStorageEx IsEqualGUID GetRestrictedErrorInfo SetRestrictedErrorInfo DllGetClassObject DllCanUnloadNow DllRegisterServer IUnknown_QueryService IUnknown_Set IUnknown_AtomicRelease I_RpcBindingInqLocalClientPID CStdStubBuffer_AddRef CStdStubBuffer_QueryInterface HSTRING_UserSize HSTRING_UserFree HSTRING_UserMarshal HSTRING_UserUnmarshal') },

  { purpose: 'logging', test: w('syslog vsyslog openlog closelog setlogmask asl_log asl_open asl_new NSLog NSLogv RegisterEventSource DeregisterEventSource ReportEvent OpenEventLog CloseEventLog ReadEventLog ClearEventLog GetNumberOfEventLogRecords ControlTrace StartTrace OpenTrace ProcessTrace CloseTrace WinSqmAddToStream WinSqmAddToStreamEx WinSqmIsOptedIn WinSqmIncrementDWORD WinSqmSetDWORD EnableTrace EnableTraceEx EnableTraceEx2 QueryTrace StopTrace QueryAllTraces sd_journal_print sd_journal_send WppAutoLogStart') },
  { purpose: 'devices', test: w('RegisterDeviceNotification UnregisterDeviceNotification PlaySound sndPlaySound mciSendString mciSendCommand mciGetErrorString joyGetPos joyGetPosEx OpenPrinter ClosePrinter EnumPrinters GetPrinter GetPrinterData GetDefaultPrinter SetDefaultPrinter DocumentProperties DeviceCapabilities StartDocPrinter EndDocPrinter StartPagePrinter EndPagePrinter WritePrinter StartDoc EndDoc StartPage EndPage capCreateCaptureWindow GetDevicePowerState RegisterPowerSettingNotification UnregisterPowerSettingNotification PowerCreateRequest PowerSetRequest PowerClearRequest SetSuspendState SetSystemPowerState SetCommState GetCommState SetCommTimeouts GetCommTimeouts SetCommMask SetupComm PurgeComm WaitCommEvent ClearCommError EscapeCommFunction GetCommModemStatus GetCommProperties BuildCommDCB BuildCommDCBW BuildCommDCBA BuildCommDCBAndTimeouts libusb_init libusb_open libusb_get_device_list hid_open hid_enumerate') },
  { purpose: 'devices', weak: true, test: w('DeviceIoControl NtDeviceIoControlFile ioctl') },
];

export const IMPORT_PATTERNS: readonly (ImportRule & { test: RegExp; /** Short Linux and macOS prefixes; never tried on imports from a Windows DLL. */ unixOnly?: true })[] = [
  // C++ names, mangled: Itanium (`_Zn...`, gcc and clang) and MSVC (`??2@...`).
  { purpose: 'memory', test: /^(?:_*Z(?:n[wa]|d[la])|\?\?(?:[23]|_[UV])@Y)/u },
  { purpose: 'errors', runtime: true, test: /^(?:_*ZSt(?:9terminate|\d+__throw|\d+rethrow|\d+current_exception|\d+uncaught)|_*ZNSt(?:9exception|13runtime_error|11logic_error|12length_error|12out_of_range|16invalid_argument|\d+__exception_ptr|\d+(?:bad_|system_error))|_*ZNK?St9exception|_*ZTI|_*ZTV|_*ZTS|\?terminate@@|\?_X(?:length|out|bad|invalid|runtime|over|regex)\w*@std|\?\?[01](?:exception|bad_\w+|type_info)|\?what@exception|\?_Throw_|\?_Rethrow|\?unexpected@@|\?set_(?:terminate|unexpected)@@)/u },
  { purpose: 'files', test: /^(?:_*ZN[KV]*St(?:\d+basic_(?:filebuf|ifstream|ofstream|fstream)|\d+__basic_file|10filesystem|4__fs|3__1\d+basic_(?:filebuf|ifstream|ofstream|fstream)|3__14__fs)|\?\w*@\?\$basic_(?:filebuf|ifstream|ofstream|fstream)@|\?_Fiopen@std)/u },
  { purpose: 'threads', test: /^(?:_*ZN[KV]*St(?:6thread|5mutex|15recursive_mutex|18condition_variable|12__shared_mut|3_V2)|_*ZNSt3__1(?:6thread|5mutex|18condition_variable)|_(?:Mtx|Cnd|Thrd|Tss)_|\?_Throw_C(?:pp)?_error|\?_Schedule_chore)/u },
  { purpose: 'console', weak: true, test: /^(?:_*Z(?:NSo|NSi|St(?:4c(?:out|err|in|log)|lsI|rsI|16__ostream_insert|4endl|5flush)|NSt8ios_base|NSt3__1(?:4c(?:out|err|in)|13basic_ostream|13basic_istream|8ios_base))|\?(?:cout|cerr|cin|clog|wcout)@std|\?\w*@\?\$basic_(?:ostream|istream|streambuf|ios)@|\?\?\d\?\$basic_(?:ostream|istream|streambuf|ios)@|\?_(?:Osfx|Ipfx|Lock|Unlock|Init|Addstd)@|\?(?:setstate|clear|rdbuf|flush|put|write|widen|good)@)/u },
  { purpose: 'text', test: /^(?:\?\?[01B]\w*@?(?:_Lockit|_Locinfo|locale|facet)@|\?_Getcoll@|_*Z(?:NK?S[sab]|NK?St(?:7__cxx11|3__112basic_string|6locale)|St(?:20|21|24)_Rb_tree)|\?\w*@\?\$(?:basic_string|ctype|codecvt|numpunct)@|\?_(?:Getcat|Getgloballocale|Incref|Decref|Init)@)/u },
  { purpose: 'data', test: /^(?:sqlite3_\w+|gdbm_\w+|dbm_\w+|leveldb_\w+|rocksdb_\w+|mdb_\w+|PQ[a-z]\w+|mysql_\w+|SQL(?:Alloc|Connect|Driver|Exec|Prepare|Fetch|Free|Get|Set|Bind|Col|Num|Row|Tables|Disconnect|End|Cancel|Close|Describe|Diag|Install|Config)\w*|mongoc_\w+|redis\w+|Jet[A-Z]\w+|Isam\w+)$/u },
  // Win32 families.
  { purpose: 'registry', test: /^Reg(?:Open|Create|Close|Query|Set|Delete|Enum|Get|Notify|Load|UnLoad|Save|Flush|Connect|Restore|Copy|Replace|Rename|Override|Disable|Enable)[A-Z]\w*$/u },
  { purpose: 'threads', test: /^(?:(?:Try)?(?:Acquire|Release)SRWLock\w*|(?:Create|Close|Submit|Set|Wait\w*For|Start|Cancel|Is|TrySubmit|Disassociate)Threadpool\w*|\w*Threadpool\w*Callbacks?\w*|Tp(?:Alloc|Release|Post|Wait|Set|SimpleTryPost)\w*|CallbackMayRunLong|Interlocked\w+|pthread_\w+|sem_\w+|mtx_\w+|cnd_\w+|thrd_\w+|tss_\w+|call_once|dispatch_\w+|_dispatch_\w+|semaphore_\w+)$/u },
  { purpose: 'crypto', test: /^(?:[BN]?Crypt[A-Z]\w*|CryptUI\w*|CryptXML\w*|CryptSIP\w*|Cert[A-Z]\w*|CryptCAT\w*|CryptProtect\w*|SslOpen\w*|SPApi\w*|EVP_\w+|(?:SHA(?:1|224|256|384|512)?|MD[245]|RIPEMD160|AES|DES|RC4|BF|CAST|HMAC|CMAC|RSA|DSA|DH|EC|ECDSA|ECDH|BN|X509|X509V3|PEM|PKCS\w*|ASN1|OCSP|CMS|RAND|ERR|BIO|CRYPTO|OPENSSL|OSSL|ENGINE|CONF)_\w+|CC_(?:SHA|MD)\w+|Sec(?:Key|Item|Keychain|Certificate|Trust|Policy|Code|StaticCode|Access|Identity|Digest|Encrypt|Verify|Requirement)\w*|crypto_\w+|sodium_\w+|gcry_\w+|nettle_\w+|mbedtls_\w+|wc_\w+|blake[23]\w*)$/u },
  { purpose: 'network', test: /^(?:WSA\w+|WSC\w+|Internet[A-Z]\w+|Ftp[A-Z]\w+|Gopher\w+|Http(?:Open|Send|Query|Add|End|Create|Close|Receive|Initialize|Terminate|Set|Remove|Read|Wait|Cancel)\w+|WinHttp\w+|WebSocket\w+|Dns[A-Z]\w+|WNet\w+|Ras[A-Z]\w+|Wlan\w+|Icmp\w+|URL\w+Stream\w*|CoInternet\w+|SSL_\w+|TLS_\w+|DTLS_\w+|tls_\w+|curl_\w+|nghttp[23]_\w+|gnutls_\w+|ares_\w+|uv_(?:tcp|udp|getaddrinfo)\w*|libssh2?_\w+|ssh_\w+|event_\w+|bufferevent_\w+|evhttp_\w+|zmq_\w+|CF(?:HTTP|Socket|Host|Network|ReadStreamCreateForHTTP|StreamCreatePair)\w*|nw_\w+|SCNetwork\w+|SCDynamicStore\w*)$/u },
  { purpose: 'ui', test: /^(?:Nt(?:Gdi|User)\w+|Gdip\w+|ImageList_\w+|Dwm[A-Z]\w+|D2D1\w+|DWrite\w+|D3D\w+|CreateDXGI\w+|Direct3D\w+|DirectDraw\w+|ddraw\w+|wgl[A-Z]\w+|gl[A-Z]\w+|egl[A-Z]\w+|glX\w+|vk[A-Z]\w+|glfw\w+|SDL_\w+|X(?!XH)[A-Z][A-Za-z]+\w*|xcb_\w+|wl_\w+|gtk_\w+|gdk_\w+|adw_\w+|pango_\w+|cairo_\w+|webkit_\w+|Imm[A-Z]\w+|CG(?:Context|Color|Window|Display|Event|Image|Path|Rect|Data|Font|Layer|Bitmap)\w*|CT(?:Font|Line|Frame|Run)\w*|NS(?:Rect|View|Window|Image|Color|Font|Run)\w*|_*ZN[KV]*\d+Q[A-Z]\w*|Fl_\w+|wx[A-Z]\w+)$/u },
  { purpose: 'components', test: /^(?:Co(?:Initialize|Uninitialize|Create|Get|Register|Revoke|Resume|Suspend|Set|Release|Add|Wait|Marshal|Unmarshal|Disconnect|Lock|Free|Is|Impersonate|Revert|Enable|Disable|Allow|Query|Switch|Task|Decode|Invalidate|Increment|Decrement)\w*|Ole[A-Z]\w*|Sys(?:Alloc|ReAlloc|Free|String)\w*|Variant\w+|Var[A-Z]\w+|SafeArray\w+|Ro[A-Z]\w+|Windows(?:Create|Delete|Duplicate|Get|Is|Compare|Concat|Substring|Promote|Preallocate|Replace|Trim|Inspect)String\w*|WindowsStringHasEmbeddedNull|I?_?Rpc[A-Z]\w+|Uuid\w+|Ndr[A-Z0-9]\w+|NdrClientCall\d*|MesEncode\w+|SHCreate\w*Instance\w*|SHStrDup\w*|SHGetInstanceExplorer|objc_\w+|_*objc_\w+|sel_\w+|class_\w+|method_\w+|object_\w+|protocol_\w+|ivar_\w+|swift_\w+|_*swift\w*|OBJC_\w+|_OBJC_\w+|CF[A-Z]\w+|_*NS[A-Z]\w+|xpc_\w+|_xpc_\w+|_NSConcrete\w+|_Block_\w+|Block_\w+|dbus_\w+|g_dbus_\w+|sd_bus_\w+|g_\w+|mach_msg\w*|IUnknown_\w+|napi_\w+|node_api_\w+|Py[A-Z_]\w+|JNI_\w+|lua\w*_\w+)$/u },
  { purpose: 'logging', weak: true, test: /^os_(?:release|retain)$/u },
  { purpose: 'logging', test: /^(?:Event(?:Register|Unregister|Write|Set|Activity|Enabled|Provider|Access)\w*|Etw\w+|Evt[A-Z]\w+|Trace(?:Event|Message|Set|Query)\w*|(?:Register|Unregister)TraceGuids\w*|GetTrace\w+|Tdh\w+|os_log\w*|_os_log\w*|os_signpost\w*|sd_journal_\w+)$/u },
  { purpose: 'devices', test: /^(?:SetupDi\w+|SetupAPI\w*|Setup[A-Z]\w+|CM_\w+|DevObj\w+|Hid[DP]_\w+|WinUsb_\w+|waveOut\w+|waveIn\w+|midi(?:Out|In|Stream)\w+|mixer\w+|mmio\w+|MF[A-Z]\w+|DirectSound\w+|XInput\w+|X3DAudio\w+|XAudio\w+|snd_\w+|pa_\w+|pw_\w+|Audio(?:Unit|Queue|Component|File|Object|Hardware|Services|Converter)\w*|IO(?:Service|Object|Registry|Connect|Iterator|HID|USB|Notification|Master|BSD|PM|PS)\w*|libusb_\w+|hid_\w+|v4l2?_\w+|udev_\w+|Power[A-Z]\w+)$/u },
  // Most of the Path… functions only cut and join texts. These look at the disk.
  { purpose: 'files', test: /^(?:Path(?:FileExists|IsDirectory|IsDirectoryEmpty|IsSystemFolder|MakeSystemFolder|UnmakeSystemFolder|SearchAndQualify|FindOnPath|Resolve|MakeUniqueName|YetAnotherMakeUniqueName|IsExe)|SHCreateStreamOnFile\w*|FSEvent\w+|FS(?:Path|Ref|Copy|Move|Get)\w*|(?:gz|bz|BZ2_bz)(?:open|read|write|close|Read|Write)\w*|archive_\w+|mz_zip_\w+|unz[A-Z]\w+|zip_\w+|fts\w*_\w+|acl_\w+|CreateIoRing\w*|NtNotifyChangeDirectoryFile\w*|MsiOpen\w*|FDI\w+|FCI\w+|Wow64\w*FsRedirection|Fsp\w+)$/u },
  { purpose: 'text', test: /^(?:Path[A-Z]\w+|PathCch\w+|Str(?:Str|Chr|RChr|Cmp|Cpy|Dup|Trim|To|Format|From|SpnI?|PBrk|Cat|Is|Ret|CSpn)\w*|ChrCmpI?|Hash(?:Data)?|Url[A-Z]\w+|ParseURL|u_\w+|uc?n?[a-z]+_\w+_\d+|icu_\w+|pcre2?_\w+|PCRE\w*|XML_\w+|xml\w+|json_\w+|yaml_\w+|onig\w*|re2?_\w+|(?:in|de)flate\w*|compress\w*|uncompress\w*|crc32\w*|adler32\w*|zlib\w+|ZSTD_\w+|LZ4\w+|lzma_\w+|Brotli\w+)$/u },
  { purpose: 'processes', test: /^(?:posix_spawn(?:attr|_file_actions)_\w+|Svc\w+|Ts(?:Query|Create|Attach|Set|Bind)\w+|Wtsapi\w+|Csr\w+|PowerShutdown\w*|sched_\w+|bootstrap_\w+)$/u },
  { purpose: 'errors', runtime: true, test: /^_?Unwind_\w+$/u }, // C++ and Rust stack unwinding
  { purpose: 'errors', test: /^(?:Sym[A-Z]\w+|StackWalk\w*|Wer[A-Z]\w+|DbgHelp\w+|MiniDump\w+|unw_\w+|__asan_\w+|__ubsan_\w+|__tsan_\w+|__sanitizer_\w+|sig(?:set|wait|queue|action)\w*)$/u },
  { purpose: 'math', test: /^(?:rand_r|random_r|srandom_r|initstate_r|setstate_r|drand48_r|lrand48_r)$/u },
  { purpose: 'math', test: /^(?:a?(?:sin|cos|tan)(?:h|pi)?|atan2(?:pi)?|sincos|exp(?:2|10|m1)?|pow10|log(?:2|10|1p|b)?|ilogb|pow|sqrt|rsqrt|cbrt|hypot|ceil|floor|trunc|round|roundeven|l?lround|l?lrint|rint|nearbyint|fmod|remainder|remquo|modf|frexp|ldexp|scalb|scalbn|scalbln|fabs|fmin|fmax|fdim|fma|copysign|chgsign|nextafter|nexttoward|nextup|nextdown|erf|erfc|t?gamma|lgamma|[jy][01n]|significand|drem|cabs|carg|cimag|creal|conj|cproj|c(?:exp|log|pow|sqrt|sin|cos|tan)h?|__(?:sin|cos|tan|atan|exp|log|pow)\w*(?:_finite|_stret))(?:f|l|f128|_r|f_r|l_r|_precise|_sse2)?$/u },
  // Linux, BSD and macOS names without a rule of their own above.
  { purpose: 'files', weak: true, unixOnly: true, test: /^_*(?:freading|fsetlocking|IO_\w+|srget|swbuf)$/u },
  { purpose: 'files', unixOnly: true, test: /^(?:name_to_handle_at|open_by_handle_at|hasmntopt|(?:get|set)iopolicy_np|fsctl|ffsctl|exchangedata|searchfs|listxattr|NSSearchPathForDirectoriesInDomains|NSHomeDirectory|NSTemporaryDirectory)$/u },
  { purpose: 'startup', runtime: true, unixOnly: true, test: /^_*(?:libc_start\w*|libc_early_init|dl_\w+|dyld_\w+)$/u },
  { purpose: 'threads', unixOnly: true, test: /^(?:sem(?:get|op|ctl|timedop)|semaphore_\w+|(?:get|set|make|swap)context|qos_class_\w+|thread_policy_\w+)$/u },
  { purpose: 'memory', unixOnly: true, test: /^_?(?:obstack_\w+|vm_\w+|mach_vm_\w+)$/u },
  { purpose: 'system', unixOnly: true, test: /^(?:personality|acct|klogctl|reboot|swapo(?:n|ff)|gethostuuid|gestalt\w*|Gestalt)$/u },
  { purpose: 'components', weak: true, unixOnly: true, test: /^(?:mach_(?:port|msg|error)\w*|notify_\w+|xpc_\w+|kCF\w+|kLS\w+|kUTType\w+)$/u },
  { purpose: 'network', unixOnly: true, test: /^(?:getrpc\w+|clnt_\w+|svc_\w+|xdr_\w+)$/u },
  { purpose: 'text', unixOnly: true, test: /^(?:dc?n?gettext|uuid_\w+)$/u },
  { purpose: 'security', unixOnly: true, test: /^(?:updwtmpx?|kSec\w+|LAContext\w*)$/u },
  { purpose: 'processes', unixOnly: true, test: /^(?:responsibility_\w+|LS(?:Open|Launch|Copy|Get|Set|Find|Register)\w+)$/u },
  // macOS frameworks and Objective-C classes (`OBJC_CLASS_$_NSURLSession`).
  { purpose: 'ui', unixOnly: true, test: /^(?:CG[A-Z]\w+|CI[A-Z]\w+|CT[A-Z]\w+|CA[A-Z]\w+|AX[A-Z]\w+|MTL\w+|MTK\w+|HI[A-Z]\w+|TIS\w+|UCKey\w+)$/u },
  { purpose: 'devices', unixOnly: true, test: /^(?:CV[A-Z]\w+|CM[A-Z]\w+|VT[A-Z]\w+|AV[A-Z]\w+|IO(?:Service|Registry|Object|HID|USB|PM|Connect|Notification|Iterator)\w+|kIO\w+|CMIO\w+)$/u },
  { purpose: 'network', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_(?:NS(?:Mutable)?(?:URL(?!Components|QueryItem)\w+|HTTP\w+|NetService\w*|Stream|InputStream|OutputStream)|NW\w+|WK\w+|WebView|MC\w+)$/u },
  { purpose: 'files', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_NS(?:File\w+|DirectoryEnumerator|Metadata\w+|UserDefaults|UbiquitousKeyValueStore)$/u },
  { purpose: 'data', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_(?:NS(?:Managed|Persistent|Fetch|Entity|Attribute(?:Description))\w*|CK\w+)$/u },
  { purpose: 'processes', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_(?:NS(?:Task|Workspace|RunningApplication|XPC\w+|DistributedNotificationCenter|AppleScript|AppleEvent\w+|ProcessInfo)|SMAppService)$/u },
  { purpose: 'security', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_(?:LAContext|AS\w+|NSURLCredential\w*)$/u },
  { purpose: 'threads', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_NS(?:Thread|Operation\w*|BlockOperation|RunLoop|Lock|RecursiveLock|Condition\w*)$/u },
  { purpose: 'time', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_NS(?:Date\w*|Calendar|Timer|TimeZone|ISO8601\w+)$/u },
  { purpose: 'text', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_NS(?:Mutable|Attributed|Constant|MutableAttributed)?(?:String|Scanner|Number\w*|Locale|CharacterSet|RegularExpression|JSON\w+|Predicate|UUID|Formatter|ByteCountFormatter|URLComponents|URLQueryItem|XML\w+)$/u },
  { purpose: 'devices', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_(?:AV\w+|CB\w+|IOBluetooth\w+|NSSound|NSPrint\w+|NSSpeech\w+|EK\w+|CN\w+|CL\w+|PH\w+)$/u },
  { purpose: 'ui', unixOnly: true, test: /^OBJC_(?:META)?CLASS_\$_(?:NS(?:Window\w*|View\w*|App(?:lication|earance)\w*|Menu\w*|\w*Button\w*|Text\w*|Secure\w*|Image\w*|Bitmap\w*|Color\w*|Font\w*|Event|Screen|Alert|\w*Panel|Status\w+|Pasteboard\w*|Cursor|Toolbar\w*|Table\w*|Outline\w*|Scroll\w*|Split\w*|Stack\w*|Bezier\w*|Graphics\w*|Layout\w*|Popover|Document\w*|Responder|\w*Cell|Control|Slider|Tab\w*|Box|Progress\w*|Combo\w*|\w*Gesture\w*|Visual\w*|Collection\w*|Animation\w*|Touch\w*|Tracking\w*|Shadow|Gradient|OpenGL\w*|UserNotification\w*|Open\w+|Save\w+)|UN\w+|UI\w+|CA\w+|SK\w+|SCN\w+|MT[KL]\w+|CI\w+)$/u },
  { purpose: 'errors', unixOnly: true, test: /^OBJC_(?:EHTYPE|(?:META)?CLASS)_\$_NS(?:Exception|Error|Assertion\w*)$/u },
  { purpose: 'basics', runtime: true, unixOnly: true, test: /^(?:OBJC_(?:(?:META)?CLASS|IVAR|EHTYPE)_\$_\w+(?:\.\w+)?|NS\w+(?:Key|Name|Notification|Domain|Attribute\w*|Mode\w*)|NSStringFrom\w+|NS\w+FromString|NSZeroRect|NSZeroPoint|NSZeroSize)$/u },
  // C strings: any `str...`, `wcs...`, `mbs...`, `is...` or `to...` name not listed above.
  { purpose: 'text', test: /^(?:str|wcs|wcp|mbs|mbstr|ismb|wmem|_*mbc|lstr)[a-z0-9_]+$/u },
  { purpose: 'text', test: /^isw?(?:alnum|alpha|ascii|blank|cntrl|csymf?|digit|graph|hexnumber|ideogram|lower|number|phonogram|print|punct|rune|space|special|upper|xdigit|leadbyte)(?:_l)?$/u },
  // `Nt`/`Zw`/`Rtl` calls into Windows internals that no rule above names.
  { purpose: 'system', weak: true, test: /^(?:Nt|Zw|Rtl|Ldr|Ki|Dbg)[A-Z]\w+$/u },
];

/** Used only when the name says nothing. API-set names (`api-ms-win-core-file-l1-1-0.dll`) are the most precise. */
export const LIBRARY_PURPOSES: readonly { purpose: Purpose; test: RegExp; weak?: true; runtime?: true }[] = [
  { purpose: 'files', test: /^api-ms-win-(?:core-(?:file|path|io|privateprofile|version|largeinteger)|crt-filesystem|shcore-stream|shell-shellfolders)/u },
  { purpose: 'registry', test: /^api-ms-win-(?:core-registry|core-registryuserspecific|downlevel-advapi32-l1)/u },
  { purpose: 'threads', test: /^api-ms-win-core-(?:synch|threadpool|interlocked|fibers|processthreads)/u, weak: true },
  { purpose: 'processes', test: /^api-ms-win-(?:core-(?:psapi|toolhelp|namedpipe|job|processtopology|processsnapshot)|service|crt-process|session)/u },
  { purpose: 'memory', test: /^api-ms-win-(?:core-(?:heap|memory)|crt-heap)/u },
  { purpose: 'errors', test: /^api-ms-win-core-(?:errorhandling|debug|rtlsupport|windowserrorreporting)/u },
  { purpose: 'loading', test: /^api-ms-win-core-(?:libraryloader|delayload|sidebyside|apiquery|kernel32-legacy-res)/u },
  { purpose: 'console', test: /^api-ms-win-(?:core-console|crt-conio)/u },
  { purpose: 'time', test: /^api-ms-win-(?:core-(?:profile|datetime|timezone|realtime)|crt-time)/u },
  { purpose: 'system', test: /^api-ms-win-(?:core-(?:sysinfo|processenvironment|wow64|appcompat|systemtopology|kernel32|misc)|crt-environment|appmodel|power|core-quirks|core-featurestaging)/u },
  { purpose: 'text', test: /^api-ms-win-(?:core-(?:localization|string|stringansi|shlwapi|normalization|atoms|url)|crt-(?:string|convert|locale|multibyte|utility))/u },
  { purpose: 'math', test: /^api-ms-win-crt-math/u },
  { purpose: 'files', test: /^api-ms-win-crt-stdio/u, weak: true },
  { purpose: 'startup', test: /^api-ms-win-crt-(?:runtime|private)/u, runtime: true },
  { purpose: 'components', test: /^(?:api-ms-win-(?:core-(?:com|winrt|marshal)|shcore-obsolete)|ole32|oleaut32|combase|rpcrt4|propsys|libobjc)/u },
  { purpose: 'logging', test: /^(?:api-ms-win-eventing|wevtapi|tdh)/u },
  { purpose: 'security', test: /^(?:api-ms-win-(?:security|base-util|core-privilege)|samlib|samcli|netutils|wtsapi32|userenv|credui|profapi|authz)/u },
  { purpose: 'crypto', test: /^(?:bcrypt|bcryptprimitives|ncrypt|crypt32|cryptsp|cryptbase|cryptui|wintrust|secur32|sspicli|schannel|rsaenh|libcrypto|libeay32|libsodium|libgcrypt)/u },
  { purpose: 'network', test: /^(?:ws2_32|wsock32|mswsock|wininet|winhttp|urlmon|dnsapi|iphlpapi|httpapi|rasapi32|wlanapi|websocket|webio|netapi32|srvcli|wkscli|mpr|libcurl|libssl|ssleay32|nghttp2|cfnetwork|network\.framework)/u },
  { purpose: 'ui', test: /^(?:(?:ext|api)-ms-win-(?:rtcore-)?(?:ntuser|gdi|shell|gui|dwmapi|uxtheme|mf|dx)|user32|gdi32|gdi32full|win32u|comctl32|comdlg32|uxtheme|dwmapi|dwrite|d2d1|d3d\w*|dxgi|dcomp|ddraw|opengl32|glu32|gdiplus|msimg32|imm32|shell32|shcore|oleacc|uiautomationcore|riched20|msftedit|windowscodecs|libx11|libxcb|libgtk|libgdk|libqt|qt\d|libsdl|sdl2?|vulkan-1|appkit|coregraphics|quartzcore)/u },
  { purpose: 'devices', test: /^(?:setupapi|cfgmgr32|devobj|hid|winusb|winspool|winmm|avrt|mf\w*|mfplat|xinput\w*|dsound|mmdevapi|xaudio\w*|powrprof|libusb|libasound|libpulse|coreaudio|audiotoolbox|iokit)/u },
  { purpose: 'errors', test: /^(?:dbghelp|dbgcore|wer|faultrep|imagehlp)/u },
  { purpose: 'files', test: /^(?:version|cabinet|msi|libarchive)/u },
  { purpose: 'data', test: /^(?:sqlite3|winsqlite3|libsqlite3|odbc32|odbccp32|esent|libpq|libmysql|libmariadb|mongoc)/u },
  { purpose: 'text', test: /^(?:normaliz|usp10|icu\w*|libiconv|libintl|msys-intl|libpcre\w*|msys-pcre\w*|libxml2|zlib\w*|libz|libzstd|liblzma|libbz2|libbrotli\w*|mlang)/u },
  { purpose: 'startup', test: /^(?:vcruntime\d+|libgcc_s|libstdc\+\+|msvcp\d+|concrt\d+|libunwind|libsystem_startup)/u, runtime: true },
  { purpose: 'processes', test: /^(?:psapi|taskschd|servicecore|advpack)/u },
];

/** DLLs that some programs import by number only; Ghidra names those `Ordinal_<n>`. */
export const ORDINAL_NAMES: Record<string, Record<number, string>> = {
  'ws2_32.dll': { 1: 'accept', 2: 'bind', 3: 'closesocket', 4: 'connect', 5: 'getpeername', 6: 'getsockname', 7: 'getsockopt', 8: 'htonl', 9: 'htons', 10: 'ioctlsocket', 11: 'inet_addr', 12: 'inet_ntoa', 13: 'listen', 14: 'ntohl', 15: 'ntohs', 16: 'recv', 17: 'recvfrom', 18: 'select', 19: 'send', 20: 'sendto', 21: 'setsockopt', 22: 'shutdown', 23: 'socket', 51: 'gethostbyaddr', 52: 'gethostbyname', 53: 'getprotobyname', 54: 'getprotobynumber', 55: 'getservbyname', 56: 'getservbyport', 57: 'gethostname', 111: 'WSAGetLastError', 112: 'WSASetLastError', 115: 'WSAStartup', 116: 'WSACleanup', 151: '__WSAFDIsSet' },
  'oleaut32.dll': { 2: 'SysAllocString', 3: 'SysReAllocString', 4: 'SysAllocStringLen', 5: 'SysReAllocStringLen', 6: 'SysFreeString', 7: 'SysStringLen', 8: 'VariantInit', 9: 'VariantClear', 10: 'VariantCopy', 11: 'VariantCopyInd', 12: 'VariantChangeType', 15: 'SafeArrayCreate', 16: 'SafeArrayDestroy', 17: 'SafeArrayGetDim', 18: 'SafeArrayGetElemsize', 19: 'SafeArrayGetUBound', 20: 'SafeArrayGetLBound', 23: 'SafeArrayAccessData', 24: 'SafeArrayUnaccessData', 25: 'SafeArrayGetElement', 26: 'SafeArrayPutElement', 149: 'SysStringByteLen', 150: 'SysAllocStringByteLen', 161: 'LoadTypeLib', 162: 'LoadRegTypeLib', 163: 'RegisterTypeLib', 186: 'UnRegisterTypeLib', 200: 'GetErrorInfo', 201: 'SetErrorInfo', 202: 'CreateErrorInfo' },
  'comctl32.dll': { 17: 'InitCommonControls', 344: 'TaskDialog', 345: 'TaskDialogIndirect', 380: 'LoadIconMetric', 410: 'SetWindowSubclass', 412: 'RemoveWindowSubclass', 413: 'DefSubclassProc' },
};

const MACHO_SUFFIX = /\$(?:INODE64|DARWIN_EXTSN|UNIX2003|NOCANCEL|1050|fstype\w*)/gu;

/** The spellings under which a rule may know this import, most exact first. */
export function importForms(library: string, name: string): string[] {
  const lib = library.toLowerCase();
  let n = name.replace(/^__imp_/u, '').replace(/@+(?:GLIBC|GCC|GLIBCXX|CXXABI|OPENSSL|LIB)\w*[\w.]*$/u, '');
  const ordinal = /^(?:Ordinal[_ ]?|#)(\d+)$/iu.exec(n)?.[1];
  if (ordinal) n = ORDINAL_NAMES[lib]?.[Number(ordinal)] ?? n;
  // Mach-O puts one underscore before every C name.
  if (/\.dylib$|\.framework|\.tbd$/u.test(lib)) n = n.replace(/^_/u, '').replace(MACHO_SUFFIX, '');
  n = n.replace(/^_o_/u, '').replace(/^K32(?=[A-Z])/u, '').replace(/^_*__wrap_/u, ''); // private C runtime re-exports (`_o__initterm`), kernel32's psapi copies, linker wraps
  const out: string[] = [];
  const add = (s: string) => { if (s && !out.includes(s)) out.push(s); };
  const spread = (change: (s: string) => string) => { for (const s of [...out]) add(change(s)); };
  add(n);
  spread((s) => s.replace(/^_*(\w+?)_chk$/u, '$1').replace(/^__(?:isoc99|isoc23|GI|libc|posix|bsd|nl_C|xpg)_/u, '')); // fortified and versioned glibc names
  spread((s) => s.replace(/_unlocked$/u, ''));
  spread((s) => (/^[?]|^_*Z/u.test(s) ? s : s.replace(/^_+/u, '')));
  spread((s) => s.replace(/(?:_nolock|_dbg)$/u, ''));
  spread((s) => s.replace(/_[sl]$/u, ''));
  spread((s) => s.replace(/(?:64i32|32i64|64|32)$/u, ''));
  spread((s) => (/[a-z0-9](?:Ex)?[AW]$/u.test(s) ? s.slice(0, -1) : s)); // Win32 text variants: CreateFileW, CreateFileA
  return out;
}

const nameIndex = new Map<string, ImportRule>();
for (const rule of IMPORT_NAMES) for (const n of rule.test) if (!nameIndex.has(n)) nameIndex.set(n, rule);

export interface Classified {
  purpose: Purpose;
  /** How it was decided. `library` is the weakest. */
  by: 'name' | 'pattern' | 'library';
  weak: boolean;
  runtime: boolean;
}

/** `library` may be empty (Linux ELF). Returns null when nothing fits. */
export function classifyImport(library: string, name: string): Classified | null {
  const forms = importForms(library, name);
  const done = (r: { purpose: Purpose; weak?: true; runtime?: true }, by: Classified['by']): Classified => ({ purpose: r.purpose, by, weak: r.weak === true, runtime: r.runtime === true });
  for (const f of forms) { const rule = nameIndex.get(f); if (rule) return done(rule, 'name'); }
  const windows = /\.(?:dll|exe|drv|sys|ocx|cpl)$/iu.test(library);
  for (const f of forms) for (const rule of IMPORT_PATTERNS) if (!(rule.unixOnly && windows) && rule.test.test(f)) return done(rule, 'pattern');
  const lib = library.toLowerCase().replace(/^.*\//u, '');
  if (lib) for (const rule of LIBRARY_PURPOSES) if (rule.test.test(lib)) return done(rule, 'library');
  return null;
}

// What an import list can't show. Check these before writing anything from it.

/**
 * Win32 functions that Microsoft's C runtime itself calls. A program that links that runtime statically imports most of
 * them whatever it does: node-pty's 3-function `conpty_console_list.node` imports 72 of these, `CreateFileW` included.
 */
export const STATIC_CRT_IMPORTS: ReadonlySet<string> = new Set(w(`
  QueryPerformanceCounter GetCurrentProcessId GetCurrentThreadId GetSystemTimeAsFileTime InitializeSListHead RtlCaptureContext RtlLookupFunctionEntry RtlVirtualUnwind IsDebuggerPresent UnhandledExceptionFilter SetUnhandledExceptionFilter GetStartupInfoW IsProcessorFeaturePresent GetModuleHandleW
  RtlUnwindEx RtlUnwind RtlPcToFileHeader GetLastError SetLastError EnterCriticalSection LeaveCriticalSection DeleteCriticalSection InitializeCriticalSectionAndSpinCount InitializeCriticalSectionEx TlsAlloc TlsGetValue TlsSetValue TlsFree FlsAlloc FlsGetValue FlsSetValue FlsFree FreeLibrary GetProcAddress LoadLibraryExW RaiseException
  GetStdHandle WriteFile GetModuleFileNameW GetCurrentProcess ExitProcess TerminateProcess GetModuleHandleExW GetCommandLineA GetCommandLineW HeapAlloc HeapFree HeapSize HeapReAlloc GetProcessHeap CompareStringW LCMapStringW GetFileType FindClose FindFirstFileExW FindNextFileW IsValidCodePage GetACP GetOEMCP GetCPInfo
  MultiByteToWideChar WideCharToMultiByte GetEnvironmentStringsW FreeEnvironmentStringsW SetEnvironmentVariableW SetStdHandle GetStringTypeW FlushFileBuffers GetConsoleOutputCP GetConsoleCP GetConsoleMode ReadConsoleW GetFileSizeEx SetFilePointerEx CloseHandle CreateFileW WriteConsoleW ReadFile EncodePointer DecodePointer
  GetLocaleInfoW IsValidLocale GetUserDefaultLCID EnumSystemLocalesW OutputDebugStringW GetTimeZoneInformation InterlockedFlushSList VirtualProtect VirtualQuery GetSystemInfo`));
const STATIC_CRT_SIGNS = w('GetStringTypeW LCMapStringW GetOEMCP IsValidCodePage FreeEnvironmentStringsW SetStdHandle GetConsoleMode WriteConsoleW');
const CRT_DLL = /^(?:ucrtbase|msvcr\w*|vcruntime\d*|api-ms-win-crt-)/iu;
/** Go's runtime asks for these by name and finds everything else (files, sockets) while running. */
const GO_SIGNS = w('AddVectoredContinueHandler GetQueuedCompletionStatusEx SetProcessPriorityBoost CreateWaitableTimerExW WerSetFlags SwitchToThread');

export interface ImportCaveats {
  /** The program carries its own copy of Microsoft's C runtime: treat STATIC_CRT_IMPORTS as start-up code. */
  staticCrt: boolean;
  /** Looks like a Go program: its import list leaves out nearly everything it uses. */
  goRuntime: boolean;
  /** It can find more functions by name while running (GetProcAddress, dlsym). True for most programs. */
  looksUpMore: boolean;
}

export function importCaveats(imports: readonly { library: string; name: string }[]): ImportCaveats {
  const names = new Set(imports.map((i) => i.name));
  const has = (list: readonly string[]) => list.filter((n) => names.has(n)).length;
  const libs = new Set(imports.map((i) => i.library.toLowerCase()));
  return {
    staticCrt: ![...libs].some((l) => CRT_DLL.test(l)) && has(STATIC_CRT_SIGNS) >= 7,
    goRuntime: libs.size === 1 && libs.has('kernel32.dll') && imports.length < 80 && has(GO_SIGNS) >= 5,
    looksUpMore: names.has('GetProcAddress') || names.has('dlsym') || names.has('_dlsym') || names.has('LdrGetProcedureAddress'),
  };
}

/** Classifies a whole import list, folding the C runtime's own calls when the program carries a static copy of it. */
export function classifyImports<T extends { library: string; name: string }>(imports: readonly T[]): { item: T; result: Classified | null }[] {
  const { staticCrt } = importCaveats(imports);
  return imports.map((item) => {
    const r = classifyImport(item.library, item.name);
    return { item, result: r && staticCrt && STATIC_CRT_IMPORTS.has(item.name) ? { ...r, runtime: true } : r };
  });
}

/**
 * Imports specific enough for a sentence of their own. Each sentence says what the program can ask for, never what it
 * does. Match against `importForms()`. Everything not listed here should stay a group count.
 */
export const NOTABLE_IMPORTS: readonly { id: string; says: string; purpose: Purpose; names: readonly string[] }[] = [
  { id: 'starts-programs', purpose: 'processes', says: 'can start other programs', names: w('CreateProcess CreateProcessAsUser CreateProcessWithLogon CreateProcessWithToken ShellExecute ShellExecuteEx WinExec system wsystem popen wpopen execl execlp execle execv execve execvp execvpe fexecve posix_spawn posix_spawnp spawnl spawnlp spawnv spawnve spawnvp spawnvpe wspawnl wspawnv wspawnve wspawnvp wspawnvpe') },
  { id: 'other-programs-memory', purpose: 'processes', says: 'can read or change the memory of other programs', names: w('ReadProcessMemory WriteProcessMemory NtReadVirtualMemory NtWriteVirtualMemory VirtualAllocEx CreateRemoteThread CreateRemoteThreadEx process_vm_readv process_vm_writev task_for_pid ptrace') },
  { id: 'lists-programs', purpose: 'processes', says: 'can list the programs that are running', names: w('CreateToolhelp32Snapshot EnumProcesses Process32First proc_listpids proc_listallpids') },
  { id: 'installs-service', purpose: 'processes', says: 'can install a Windows service', names: w('CreateService') },
  { id: 'writes-registry', purpose: 'registry', says: 'can write to the Windows registry', names: w('RegSetValue RegSetValueEx RegSetKeyValue RegCreateKey RegCreateKeyEx RegDeleteKey RegDeleteKeyEx RegDeleteTree RegDeleteValue SHSetValue NtSetValueKey') },
  { id: 'reads-registry', purpose: 'registry', says: 'can read the Windows registry', names: w('RegOpenKey RegOpenKeyEx RegQueryValue RegQueryValueEx RegGetValue RegEnumKeyEx RegEnumValue SHGetValue NtQueryValueKey') },
  { id: 'connects', purpose: 'network', says: 'can open network connections', names: w('connect WSAConnect WSAConnectByName ConnectEx InternetConnect InternetOpenUrl HttpSendRequest HttpSendRequestEx WinHttpConnect WinHttpSendRequest URLDownloadToFile URLOpenBlockingStream curl_easy_perform CFReadStreamCreateForHTTPRequest nw_connection_create SSL_connect') },
  { id: 'listens', purpose: 'network', says: 'can accept network connections from others', names: w('listen accept accept4 WSAAccept AcceptEx HttpCreateRequestQueue HttpReceiveHttpRequest nw_listener_create') },
  { id: 'deletes-files', purpose: 'files', says: 'can delete files', names: w('DeleteFile unlink unlinkat wunlink remove wremove RemoveDirectory rmdir SHFileOperation NtDeleteFile') },
  { id: 'watches-files', purpose: 'files', says: 'can watch folders for changes', names: w('ReadDirectoryChanges ReadDirectoryChangesEx FindFirstChangeNotification inotify_add_watch fanotify_mark FSEventStreamCreate') },
  { id: 'keyboard-hooks', purpose: 'ui', says: 'can listen for keys or mouse moves outside its own window', names: w('SetWindowsHookEx GetAsyncKeyState RegisterRawInputDevices CGEventTapCreate') },
  { id: 'sends-input', purpose: 'ui', says: 'can press keys or move the mouse itself', names: w('SendInput keybd_event mouse_event SetCursorPos CGEventPost') },
  { id: 'reads-clipboard', purpose: 'ui', says: 'can read the clipboard', names: w('GetClipboardData OleGetClipboard') },
  { id: 'encrypts', purpose: 'crypto', says: 'can encrypt or decrypt data', names: w('CryptEncrypt CryptDecrypt BCryptEncrypt BCryptDecrypt NCryptEncrypt NCryptDecrypt EVP_EncryptInit_ex EVP_DecryptInit_ex EVP_CipherInit_ex AES_encrypt CCCrypt CryptProtectData CryptUnprotectData') },
  { id: 'saved-passwords', purpose: 'security', says: 'can use passwords saved in the system', names: w('CredRead CredWrite CredEnumerate SecItemCopyMatching SecItemAdd SecKeychainFindGenericPassword SecKeychainAddGenericPassword') },
  { id: 'unlocks-data', purpose: 'security', says: 'can unlock data that Windows locked for this user', names: w('CryptUnprotectData') },
  { id: 'printing', purpose: 'devices', says: 'can print', names: w('OpenPrinter StartDocPrinter StartDoc PrintDlg PrintDlgEx') },
  { id: 'shuts-down', purpose: 'processes', says: 'can shut down or restart the computer', names: w('ExitWindowsEx InitiateSystemShutdown InitiateSystemShutdownEx InitiateShutdown') },
];
const notableIndex = new Map<string, string[]>();
for (const n of NOTABLE_IMPORTS) for (const name of n.names) notableIndex.set(name, [...(notableIndex.get(name) ?? []), n.id]);
export function notableFor(library: string, name: string): string[] {
  for (const f of importForms(library, name)) { const ids = notableIndex.get(f); if (ids) return ids; }
  return [];
}
