// What .NET library methods are for, and which names the compiler makes up.
//
// Every answer here is our reading of a NAME, never an REA finding, and it says what code CAN do, not what it does.
// `weak`: the name fits but proves nothing alone (`CloseHandle`), so it must not open a card by itself.
// `runtime`: compilers put it in nearly every program, whoever wrote it.
import type { Purpose } from '../purposes.js';
import { w } from './split.js';

// .NET. REA 6.7 and later name the type that owns each called method (`target_declaring_type`), which settles most
// calls exactly. Projects made before the adapter passes it on have only the member's name and signature.

export interface TypeRule { purpose: Purpose; test: RegExp; member?: RegExp; weak?: true; runtime?: true }

/** Tried in order against the owning type's full name, e.g. `System.IO.File`. */
export const DOTNET_TYPE_RULES: readonly TypeRule[] = [
  { purpose: 'basics', runtime: true, test: /^System\.Runtime\.CompilerServices\./u }, // await and compiler plumbing
  { purpose: 'errors', test: /(?:Exception|ExceptionDispatchInfo|ExceptionFilter)$|^System\.IO\.ErrorEvent\w*$/u },
  // Every class that tidies up after itself tells the runtime so, and the compiler asks for the thread in each `yield`.
  { purpose: 'memory', runtime: true, test: /^System\.GC$/u },
  { purpose: 'threads', runtime: true, test: /^System\.Environment$/u, member: /^get_CurrentManagedThreadId$/u },
  { purpose: 'time', test: /^System\.Environment$/u, member: /^get_TickCount(?:64)?$/u },
  { purpose: 'errors', test: /^System\.Environment$/u, member: /^get_StackTrace$/u },
  { purpose: 'startup', test: /^System\.Environment$/u, member: /^get_HasShutdownStarted$/u },
  // Holds a password in memory, or a piece of a settings file. Neither checks anything.
  { purpose: 'text', test: /^System\.Security\.(?:SecureString|SecurityElement)$/u },
  { purpose: 'basics', runtime: true, test: /^System\.Security\.(?:\w+Attribute|SecurityRuleSet|SecurityCriticalScope)$/u },
  // Says where a folder is. Nothing is read or written yet.
  { purpose: 'files', weak: true, test: /^System\.Environment$/u, member: /^(?:GetFolderPath|(?:get|set)_CurrentDirectory|get_SystemDirectory|GetLogicalDrives)$/u },
  { purpose: 'files', weak: true, test: /^System\.IO\.Path$/u },
  { purpose: 'startup', test: /^System\.Environment$/u, member: /^(?:Exit|FailFast|GetCommandLineArgs|get_CommandLine|(?:get|set)_ExitCode)$/u },
  { purpose: 'text', runtime: true, test: /^System\.Environment$/u, member: /^(?:get_NewLine|GetResourceString)$/u },
  { purpose: 'system', test: /^System\.(?:Environment|OperatingSystem|AppContext)$/u },
  { purpose: 'console', test: /^(?:System\.Console\w*|Spectre\.Console\b.*|Terminal\.Gui\b.*|ConsoleTables\b.*)$/u },
  { purpose: 'time', test: /^(?:System\.(?:DateTime\w*|DateOnly|TimeOnly|TimeSpan|TimeZone\w*|TimeProvider|Timers\..*|Diagnostics\.Stopwatch|Threading\.(?:Timer\w*|PeriodicTimer))|NodaTime\b.*|Quartz\b.*|Cronos\b.*|NCrontab\b.*)$/u },
  { purpose: 'math', test: /^System\.(?:Math|MathF|Random|Decimal|Double|Single|Half|Numerics\..*|BitOperations)$/u },
  { purpose: 'registry', test: /^Microsoft\.Win32\.Registry\w*$/u },
  { purpose: 'ui', test: /^Microsoft\.Win32\.\w*Dialog$/u },
  { purpose: 'devices', test: /^(?:System\.(?:IO\.Ports|Drawing\.Printing|Printing|Media)\b.*|NAudio\b.*|CSCore\b.*|HidLibrary\b.*|LibUsbDotNet\b.*|InTheHand\b.*|Windows\.(?:Devices|Media)\b.*|AForge\b.*|OpenCvSharp\b.*)$/u },
  // Mostly asked about the program itself: how much memory it uses, where its own file is.
  { purpose: 'system', test: /^System\.Diagnostics\.Process$/u, member: /^(?:GetCurrentProcess|GetProcess(?:es(?:ByName)?|ById)|Dispose|Refresh|get_(?:Id|SessionId|MachineName|ProcessName|MainModule|Modules|StartTime|Threads|Handle|HandleCount|SafeHandle|BasePriority|PriorityClass|Responding|\w+MemorySize64|\w*WorkingSet64|\w+ProcessorTime))$/u },
  { purpose: 'system', test: /^System\.Diagnostics\.ProcessModule\w*$/u },
  { purpose: 'processes', test: /^System\.(?:Diagnostics\.(?:Process(?:StartInfo|Thread\w*)?|DataReceivedEvent\w*)|ServiceProcess\b.*)$/u },
  { purpose: 'sharing', test: /^System\.IO\.(?:Pipes|MemoryMappedFiles)\b.*$/u },
  { purpose: 'files', test: /^(?:System\.IO\.(?:File\w*|Directory\w*|Drive\w*|RandomAccess|IsolatedStorage\b.*|Compression\b.*|Packaging\b.*|Enumeration\b.*|IODescriptionAttribute|WaitForChangedResult|RenamedEvent\w*|NotifyFilters)|System\.Diagnostics\.FileVersionInfo|Microsoft\.VisualBasic\.FileIO\b.*|Windows\.Storage\b.*|ICSharpCode\.SharpZipLib\b.*|SharpCompress\b.*|Ionic\.Zip\b.*|SevenZip\b.*)$/u },
  { purpose: 'files', weak: true, test: /^System\.IO\.(?:Stream|StreamReader|StreamWriter|TextReader|TextWriter|BinaryReader|BinaryWriter|BufferedStream|SeekOrigin)$/u },
  { purpose: 'text', test: /^System\.IO\.(?:StringReader|StringWriter|MemoryStream|UnmanagedMemory\w*)$/u },
  { purpose: 'crypto', test: /^(?:System\.Security\.Cryptography\b.*|Org\.BouncyCastle\b.*|BCrypt\b.*|NSec\b.*|Sodium\b.*)$/u },
  { purpose: 'security', test: /^(?:System\.(?:Security|DirectoryServices|IdentityModel|Web\.Security)\b.*|Microsoft\.(?:Identity|IdentityModel|AspNetCore\.(?:Authentication|Authorization|Identity|DataProtection))\b.*|CredentialManagement\b.*|Meziantou\.Framework\.Win32\b.*)$/u },
  // Only turn text into another form.
  { purpose: 'text', test: /^System\.(?:Net\.WebUtility|Web\.HttpUtility|Web\.Script\.Serialization\b.*)$/u },
  { purpose: 'network', test: /^(?:System\.(?:Net|ServiceModel|Web|Runtime\.Remoting)\b.*|Microsoft\.(?:AspNetCore|AspNet|Owin|Azure|Graph|Rest|WebTools|Extensions\.Http)\b.*|Grpc\b.*|RestSharp\b.*|Refit\b.*|Flurl\b.*|MQTTnet\b.*|Azure\b.*|Amazon\b.*|Google\.(?:Apis|Cloud)\b.*|Octokit\b.*|LibGit2Sharp\b.*|MailKit\b.*|MimeKit\b.*|Renci\.SshNet\b.*|FluentFTP\b.*|RabbitMQ\b.*|Confluent\b.*|MassTransit\b.*|WebSocketSharp\b.*|SuperSocket\b.*|Fleck\b.*|Discord\b.*|Telegram\b.*|Windows\.(?:Networking|Web)\b.*|Microsoft\.Web\.WebView2\b.*|CefSharp\b.*)$/u },
  { purpose: 'data', test: /^(?:System\.Data\b.*|Microsoft\.(?:Data|EntityFrameworkCore)\b.*|Dapper\b.*|Npgsql\b.*|MySql\b.*|MySqlConnector\b.*|MongoDB\b.*|LiteDB\b.*|SQLite\w*\b.*|SQLitePCL\b.*|Oracle\b.*|StackExchange\.Redis\b.*|Realms?\b.*|Raven\b.*|NHibernate\b.*|FluentMigrator\b.*)$/u },
  { purpose: 'ui', test: /^(?:System\.(?:Windows|Drawing)\b.*|Avalonia\b.*|Microsoft\.(?:UI|Maui|Toolkit|Xaml|Xna|Windows\.(?:Shell|Controls|Themes|AppNotifications)|Office\.Interop|AspNetCore\.Components)\b.*|Xamarin\b.*|Windows\.UI\b.*|SkiaSharp\b.*|HarfBuzzSharp\b.*|SixLabors\b.*|ImageMagick\b.*|Gtk\b.*|Gdk\b.*|Eto\b.*|MaterialDesign\w*\b.*|MahApps\b.*|ControlzEx\b.*|DevExpress\b.*|Telerik\b.*|Syncfusion\b.*|Infragistics\b.*|Prism\b.*|CommunityToolkit\b.*|GalaSoft\b.*|ReactiveUI\b.*|LiveCharts\w*\b.*|OxyPlot\b.*|UnityEngine\b.*|UnityEditor\b.*|Godot\b.*|Stride\b.*|SharpDX\b.*|Vortice\b.*|OpenTK\b.*|Silk\.NET\b.*|ImGuiNET\b.*|H\.NotifyIcon\b.*|Hardcodet\b.*)$/u },
  { purpose: 'logging', test: /^(?:System\.Diagnostics\.(?:Trace\w*|EventLog\w*|Eventing\b.*|Tracing\b.*|DiagnosticSource|DiagnosticListener|Activity\w*|\w*Switch|\w*Listener|Metrics\b.*|CorrelationManager)|System\.Runtime\.Diagnostics\b.*|Microsoft\.(?:Extensions\.Logging|ApplicationInsights|Diagnostics)\b.*|Serilog\b.*|NLog\b.*|log4net\b.*|OpenTelemetry\b.*|Sentry\b.*|Elmah\b.*)$/u },
  { purpose: 'errors', test: /^(?:System\.(?:Diagnostics\.(?:Debug\w*|Stack\w*|Contracts\b.*|DebuggerAttributes)|Runtime\.ExceptionServices\b.*|Runtime\.ConstrainedExecution\b.*)|Polly\b.*)$/u },
  { purpose: 'system', test: /^(?:System\.(?:Management|Configuration)\b.*|System\.Diagnostics\.PerformanceCounter\w*|System\.Runtime\.InteropServices\.(?:RuntimeInformation|OSPlatform|RuntimeEnvironment)|Microsoft\.Win32\.(?:SystemEvents|UserPreference\w*|PowerMode\w*|Session\w*)|Microsoft\.Extensions\.(?:Configuration|Options|Hosting)\b.*|Windows\.(?:System|ApplicationModel)\b.*)$/u },
  { purpose: 'components', test: /^(?:System\.(?:Runtime\.InteropServices|EnterpriseServices)\b.*|Microsoft\.Win32\.SafeHandles\b.*|Microsoft\.VisualBasic\.Interaction|MicroCom\b.*|WinRT\b.*|Vanara\b.*|PInvoke\b.*|Windows\.Win32\b.*)$/u },
  { purpose: 'loading', runtime: true, test: /^System\.(?:Resources\b.*|ComponentModel\.ComponentResourceManager)$/u }, // the app's own texts and pictures, through generated code
  { purpose: 'loading', test: /^(?:System\.(?:Reflection\b.*|Activator|AppDomain\w*|Runtime\.Loader\b.*|CodeDom\b.*|ComponentModel\.Composition\b.*|Composition\b.*|Runtime\.Versioning\b.*)|Microsoft\.(?:CodeAnalysis|CSharp|Extensions\.DependencyInjection|Extensions\.DependencyModel)\b.*|Mono\.Cecil\b.*|Harmony\w*\b.*|Autofac\b.*|Castle\b.*|Ninject\b.*|Unity\b.*|DryIoc\b.*|SimpleInjector\b.*|McMaster\.NETCore\.Plugins\b.*)$/u },
  { purpose: 'startup', test: /^(?:System\.CommandLine\b.*|CommandLine\b.*|McMaster\.Extensions\.CommandLineUtils\b.*|Mono\.Options\b.*|NDesk\.Options\b.*|Microsoft\.Extensions\.CommandLineUtils\b.*)$/u },
  { purpose: 'threads', test: /^(?:System\.(?:Threading|Reactive)\b.*|Nito\.Async\w*\b.*)$/u },
  { purpose: 'text', test: /^(?:System\.(?:String\w*|Char|CharEnumerator|Convert|BitConverter|Uri\w*|Version|Guid|FormattableString|Boolean|S?Byte|U?Int(?:16|32|64|128)|Text\b.*|Globalization\b.*|Xml\b.*|Json\b.*|Runtime\.Serialization\b.*)|Newtonsoft\.Json\b.*|MessagePack\b.*|ProtoBuf\b.*|Google\.Protobuf\b.*|YamlDotNet\b.*|CsvHelper\b.*|HtmlAgilityPack\b.*|AngleSharp\b.*|Markdig\b.*|Scriban\b.*|Humanizer\b.*|Windows\.Data\b.*|iTextSharp\b.*|iText\b.*|PdfSharp\w*\b.*|QuestPDF\b.*|DocumentFormat\.OpenXml\b.*|ClosedXML\b.*|NPOI\b.*|EPPlus\b.*|OfficeOpenXml\b.*)$/u },
  { purpose: 'basics', runtime: true, test: /^System\.(?:Object|Type|Runtime(?:Type|Method|Field)Handle|Nullable\w*|Array\w*|Delegate|MulticastDelegate|Action|Func|Predicate|Comparison|Converter|EventHandler|EventArgs|Enum|ValueType|Attribute|\w+Attribute|I[A-Z]\w+|Tuple|ValueTuple|Lazy|WeakReference|(?:ReadOnly)?(?:Span|Memory)\w*|Index|Range|U?IntPtr|Void|HashCode|Buffer\w*|ArraySegment|Progress|DBNull|MarshalByRefObject|Collections\b.*|Linq\b.*|ComponentModel\b.*|Dynamic\b.*|AsyncCallback|ResolveEventHandler|UnhandledExceptionEvent\w*|LocalDataStoreSlot|ApplicationId\w*|ActivationContext)(?:\W.*)?$/u },
  { purpose: 'basics', runtime: true, test: /^(?:Enumerator|KeyCollection|ValueCollection|ConfiguredTaskAwaiter|ConfiguredValueTaskAwaiter|SpecialFolder|AlternateLookup)$/u }, // nested types carry no namespace
];

export interface MemberRule { purpose: Purpose; names: readonly string[]; /** Must match the parameter list joined by ", ". */ params?: RegExp; weak?: true; runtime?: true }

/** Names that point to one purpose on their own. Checked against 6,250 methods called by 46 .NET programs. */
export const DOTNET_MEMBER_RULES: readonly MemberRule[] = [
  { purpose: 'files', names: w(`ReadAllText ReadAllTextAsync ReadAllLines ReadAllLinesAsync ReadAllBytes ReadAllBytesAsync ReadLines ReadLinesAsync WriteAllText WriteAllTextAsync WriteAllLines WriteAllLinesAsync WriteAllBytes WriteAllBytesAsync AppendAllText AppendAllTextAsync AppendAllLines AppendAllLinesAsync AppendText CreateText OpenText OpenRead OpenWrite
    CreateDirectory CreateSubdirectory CreateTempSubdirectory EnumerateFiles EnumerateDirectories EnumerateFileSystemEntries EnumerateFileSystemInfos GetFiles GetDirectories GetFileSystemEntries GetFileSystemInfos GetLogicalDrives GetDrives GetTempFileName SetCurrentDirectory
    GetLastWriteTime GetLastWriteTimeUtc GetCreationTime GetCreationTimeUtc GetLastAccessTime GetLastAccessTimeUtc SetLastWriteTime SetLastWriteTimeUtc SetCreationTime SetCreationTimeUtc SetLastAccessTime SetLastAccessTimeUtc get_LastWriteTime get_LastWriteTimeUtc get_CreationTime get_CreationTimeUtc get_LastAccessTime get_DirectoryName get_Extension get_AvailableFreeSpace get_TotalFreeSpace get_TotalSize get_VolumeLabel get_DriveFormat get_DriveType set_IncludeSubdirectories set_NotifyFilter CreateSymbolicLink ResolveLinkTarget ExtractToDirectory ExtractToFile CreateFromDirectory CreateEntryFromFile OpenOrCreate GetVersionInfo`) },
  { purpose: 'files', names: w('Exists Delete Move Copy Encrypt Decrypt SetAttributes GetAttributes'), params: /^string(?:, (?:string|bool|valuetype:\d+ \(System\.IO\.FileAttributes\)))*$/u },
  { purpose: 'files', weak: true, names: ['Combine', 'Join'], params: /^string(?:, string){1,3}$/u },
  { purpose: 'files', weak: true, names: w('GetFolderPath GetTempPath GetCurrentDirectory GetFullPath GetFileName GetFileNameWithoutExtension GetDirectoryName GetDirectoryRoot GetExtension GetPathRoot GetRandomFileName GetRelativePath ChangeExtension HasExtension IsPathRooted IsPathFullyQualified TrimEndingDirectorySeparator EndsInDirectorySeparator GetInvalidFileNameChars GetInvalidPathChars ReadToEnd ReadToEndAsync ReadBlock get_BaseStream CopyTo CopyToAsync get_EndOfStream') },
  { purpose: 'registry', names: w('OpenSubKey CreateSubKey DeleteSubKey DeleteSubKeyTree GetSubKeyNames GetValueNames OpenBaseKey OpenRemoteBaseKey DeleteValue GetValueKind') },
  { purpose: 'network', names: w(`PostAsync PutAsync PatchAsync GetStringAsync GetByteArrayAsync GetStreamAsync PostAsJsonAsync PutAsJsonAsync GetFromJsonAsync ReadFromJsonAsync ReadAsStringAsync ReadAsByteArrayAsync ReadAsStreamAsync EnsureSuccessStatusCode get_IsSuccessStatusCode get_StatusCode get_ReasonPhrase get_DefaultRequestHeaders set_BaseAddress DownloadString DownloadStringAsync DownloadStringTaskAsync DownloadFile DownloadFileAsync DownloadFileTaskAsync DownloadData DownloadDataAsync DownloadDataTaskAsync UploadString UploadFile UploadData UploadValues UploadStringTaskAsync
    GetRequestStream GetResponse GetResponseStream GetResponseAsync GetRequestStreamAsync set_UserAgent set_ServerCertificateCustomValidationCallback set_ServerCertificateValidationCallback set_SecurityProtocol GetHostEntry GetHostAddresses GetHostAddressesAsync GetHostEntryAsync GetHostName AcceptTcpClient AcceptTcpClientAsync AcceptSocket AcceptSocketAsync GetContext GetContextAsync SendMailAsync SendPingAsync GetAllNetworkInterfaces GetIsNetworkAvailable GetActiveTcpConnections GetIPProperties ReceiveAsync ReceiveFrom SendTo ConnectAsync get_RemoteEndPoint get_LocalEndPoint JoinMulticastGroup UseUrls MapGet MapPost MapControllers`) },
  { purpose: 'processes', names: w('WaitForExit WaitForExitAsync get_ExitCode get_HasExited set_UseShellExecute set_RedirectStandardOutput set_RedirectStandardError set_RedirectStandardInput set_CreateNoWindow set_WindowStyle set_Verb BeginOutputReadLine BeginErrorReadLine get_StandardOutput get_StandardError get_StandardInput get_MainModule CloseMainWindow add_OutputDataReceived add_ErrorDataReceived get_ProcessName get_MainWindowHandle ExecuteCommand WaitForConnection WaitForConnectionAsync') },
  { purpose: 'processes', names: ['Kill'] },
  { purpose: 'crypto', names: w('ComputeHash ComputeHashAsync HashData CreateEncryptor CreateDecryptor TransformBlock TransformFinalBlock SignData SignHash VerifyData VerifyHash ImportParameters ExportParameters ImportFromPem ImportRSAPublicKey GenerateKey GenerateIV set_IV FlushFinalBlock Unprotect GetCertHashString get_Thumbprint FixedTimeEquals DeriveKeyFromHash') },
  { purpose: 'security', names: w('get_User IsInRole WindowsIdentity Impersonate SetAccessControl GetAccessControl AddAccessRule SetAccessRule AcquireTokenInteractive AcquireTokenSilent') },
  { purpose: 'console', names: w('ReadKey ResetColor set_ForegroundColor set_BackgroundColor set_CursorVisible get_KeyAvailable SetCursorPosition get_CursorTop get_CursorLeft get_WindowWidth OpenStandardOutput OpenStandardInput OpenStandardError set_TreatControlCAsInput get_IsOutputRedirected get_IsInputRedirected add_CancelKeyPress') },
  // Console, file writer, debugger and log all have these.
  { purpose: 'console', weak: true, names: w('WriteLine Write ReadLine get_Out get_Error get_In SetOut SetError get_OutputEncoding set_OutputEncoding') },
  { purpose: 'ui', names: w('ShowDialog InitializeComponent SuspendLayout ResumeLayout PerformLayout set_ClientSize set_AutoSize EnableVisualStyles SetCompatibleTextRenderingDefault DrawImage DrawString FillRectangle add_Click set_TabIndex set_DialogResult get_DialogResult set_AutoScaleMode set_AutoScaleDimensions DragMove SetTextColor LoadComponent get_Dispatcher BeginInvokeOnMainThread') },
  { purpose: 'loading', names: w('LoadFrom LoadFile LoadWithPartialName UnsafeLoadFrom LoadFromAssemblyPath GetExecutingAssembly GetEntryAssembly GetCallingAssembly GetManifestResourceStream GetManifestResourceNames GetReferencedAssemblies GetExportedTypes GetCustomAttributes GetCustomAttribute GetMethod GetMethods GetField GetFields GetProperty GetProperties GetConstructor GetConstructors get_DeclaringType MakeGenericType MakeGenericMethod DefineDynamicAssembly CompileAssemblyFromSource GetDelegateForFunctionPointer get_Location get_CodeBase GetTypeInfo') },
  { purpose: 'time', names: w('get_Now get_UtcNow get_Today get_ElapsedMilliseconds get_Elapsed StartNew FromSeconds FromMilliseconds FromMinutes FromHours FromDays get_TotalSeconds get_TotalMilliseconds get_TotalMinutes AddDays AddHours AddMinutes AddSeconds AddMonths AddYears ToUniversalTime ToLocalTime get_TickCount64 get_TickCount ToShortDateString ToUnixTimeSeconds ToUnixTimeMilliseconds FromUnixTimeSeconds set_Interval') },
  { purpose: 'system', names: w('GetEnvironmentVariable GetEnvironmentVariables SetEnvironmentVariable ExpandEnvironmentVariables get_OSVersion get_MachineName get_UserName get_UserDomainName get_ProcessorCount get_Is64BitOperatingSystem get_Is64BitProcess IsOSPlatform get_OSDescription get_FrameworkDescription get_AppSettings get_ConnectionStrings GetSection GetConnectionString GetProcessesByName GetProcessById GetProcesses') },
  { purpose: 'memory', runtime: true, names: w('Collect SuppressFinalize ReRegisterForFinalize WaitForPendingFinalizers KeepAlive') },
  { purpose: 'data', names: w('ExecuteReader ExecuteReaderAsync ExecuteNonQuery ExecuteNonQueryAsync ExecuteScalar ExecuteScalarAsync CreateCommand set_CommandText set_CommandType AddWithValue BeginTransaction BeginTransactionAsync SaveChanges SaveChangesAsync UseSqlite UseSqlServer GetOrdinal set_ConnectionString') },
  { purpose: 'threads', names: w('QueueUserWorkItem SetApartmentState set_IsBackground CompareExchange Increment Decrement TryEnter Enter get_CurrentThread get_ManagedThreadId get_IsCancellationRequested ThrowIfCancellationRequested WaitAll WhenAll WhenAny WaitAny ConfigureAwait ContinueWith get_CompletedTask FromResult Yield EnterReadLock EnterWriteLock ExitReadLock ExitWriteLock') },
  { purpose: 'components', names: w('AllocHGlobal FreeHGlobal PtrToStructure StructureToPtr PtrToStringUni PtrToStringAnsi PtrToStringAuto PtrToStringBSTR StringToHGlobalUni StringToHGlobalAnsi StringToCoTaskMemUni FreeCoTaskMem AllocCoTaskMem ReleaseComObject FinalReleaseComObject GetTypeFromProgID GetTypeFromCLSID GetActiveObject GetLastWin32Error ReadIntPtr WriteIntPtr GetIUnknownForObject QueryInterface ThrowExceptionForHR GetHRForLastWin32Error AddrOfPinnedObject') },
  { purpose: 'text', names: w('Concat Format Substring StartsWith EndsWith IsNullOrEmpty IsNullOrWhiteSpace ToUpper ToLower ToUpperInvariant ToLowerInvariant Trim TrimStart TrimEnd Split IndexOf LastIndexOf PadLeft PadRight get_Chars Append AppendLine AppendFormat GetBytes GetCharCount GetByteCount get_UTF8 get_ASCII get_Unicode ToBase64String FromBase64String TryParse Parse ParseExact TryParseExact ToInt32 ToInt64 ToDouble ToBoolean IsMatch Match Matches Escape SerializeObject DeserializeObject Serialize Deserialize get_InvariantCulture get_CurrentCulture get_CurrentUICulture NewGuid SelectNodes SelectSingleNode LoadXml get_InnerText get_AbsoluteUri get_LocalPath EscapeDataString UnescapeDataString ReadElementString WriteStartElement WriteEndElement WriteAttributeString') },
  { purpose: 'text', names: ['GetString'], params: /^u1\[\]/u }, // Encoding.GetString(bytes); with a string it is a resource lookup
  { purpose: 'math', names: w('Sqrt Pow Abs Floor Ceiling Round Max Min Sin Cos Tan Atan2 Log Log10 Exp NextDouble NextBytes') },
  { purpose: 'errors', names: w('get_Message get_InnerException get_StackTrace get_HResult get_NativeErrorCode add_UnhandledException add_ThreadException GetBaseException') },
  { purpose: 'startup', names: w('FailFast GetCommandLineArgs get_CommandLine') },
  { purpose: 'startup', names: ['Exit'], params: /^(?:i4)?$/u },
  { purpose: 'threads', names: ['Exit'], params: /^object$/u }, // Monitor.Exit, the end of a `lock`
  { purpose: 'basics', runtime: true, names: w('GetAwaiter GetResult get_IsCompleted OnCompleted UnsafeOnCompleted AwaitOnCompleted AwaitUnsafeOnCompleted SetStateMachine SetResult SetException get_Task Dispose DisposeAsync MoveNext MoveNextAsync get_Current GetEnumerator GetAsyncEnumerator Equals GetHashCode GetType ToString ReferenceEquals op_Equality op_Inequality op_Implicit op_Explicit get_HasValue GetValueOrDefault get_Value get_Key get_Item set_Item get_Count get_Length Add AddRange Clear Contains ContainsKey Remove RemoveAt Insert TryGetValue ToArray ToList Select Where Any All First FirstOrDefault OrderBy OrderByDescending ToDictionary Cast OfType Empty GetTypeFromHandle InitializeArray Invoke BeginInvoke EndInvoke Finalize') },
];

/** What the compiler writes for `await`. */
const ASYNC_PLUMBING = new Set(w('GetAwaiter GetResult get_IsCompleted OnCompleted UnsafeOnCompleted AwaitOnCompleted AwaitUnsafeOnCompleted SetStateMachine SetResult SetException get_Task'));

const memberIndex = new Map<string, MemberRule[]>();
for (const r of DOTNET_MEMBER_RULES) for (const n of r.names) memberIndex.set(n, [...(memberIndex.get(n) ?? []), r]);

function dotnetType(type: string, member: string): { purpose: Purpose; weak: boolean; runtime: boolean } | null {
  const name = type.replace(/`\d+/gu, '');
  for (const r of DOTNET_TYPE_RULES) if (r.test.test(name) && (!r.member || r.member.test(member))) return { purpose: r.purpose, weak: r.weak === true, runtime: r.runtime === true };
  return null;
}

export interface DotnetClassified { purpose: Purpose; by: 'type' | 'signature' | 'name'; weak: boolean; runtime: boolean }

/**
 * Best available answer for a called .NET member. `declaringType` is exact; a type named in the signature
 * (`class:121 (System.Net.Http.HttpContent)`) is nearly as good; the bare name is a guess and must be labeled one.
 */
export function classifyDotnetMember(m: { name: string; parameterTypes?: readonly string[]; returnType?: string | null; declaringType?: string | null }): DotnetClassified | null {
  if (m.declaringType) { const t = dotnetType(m.declaringType, m.name); return t && { ...t, by: 'type' }; }
  if (ASYNC_PLUMBING.has(m.name)) return { purpose: 'basics', by: 'name', weak: false, runtime: true };
  const params = m.parameterTypes ?? [];
  const rules = memberIndex.get(m.name) ?? [];
  const exact = rules.find((r) => r.params?.test(params.join(', ')) ?? false);
  const hit = exact ?? rules.find((r) => !r.params);
  if (hit && !hit.runtime) return { purpose: hit.purpose, by: 'name', weak: hit.weak === true, runtime: false };
  // Types the signature mentions, leaving out the building blocks every signature is full of.
  const mentioned = [...params, m.returnType ?? ''].flatMap((t) => [...t.matchAll(/\(([\w.]+)[^)]*\)/gu)].map((x) => x[1] as string));
  const types = mentioned.map((t) => dotnetType(t, m.name)).filter((t) => t !== null);
  const found = types.filter((t) => !t.runtime);
  const first = found[0] ?? types[0];
  if (!hit && first && (found.length ? found : types).every((t) => t.purpose === first.purpose)) return { ...first, by: 'signature' };
  if (hit?.runtime && found[0] && found.every((t) => t.purpose === found[0]?.purpose)) return { ...found[0], by: 'signature' };
  return hit ? { purpose: hit.purpose, by: 'name', weak: hit.weak === true, runtime: true } : null;
}

/** Names the compiler makes up. `<PushAsync>d__0` is the body of the async method `PushAsync`. */
export const DOTNET_GENERATED: readonly { kind: 'module' | 'state-machine' | 'lambda-class' | 'lambda' | 'local-function' | 'anonymous-type' | 'dynamic-site' | 'data' | 'marker' | 'resources' | 'other'; test: RegExp; says: string }[] = [
  { kind: 'module', test: /^<Module>/u, says: 'module initializer' },
  { kind: 'state-machine', test: /^<([^>]*)>d(?:__\w+)?$/u, says: 'the body of an async or iterator method' },
  { kind: 'state-machine', test: /^VB\$StateMachine_\w+$/u, says: 'the body of an async or iterator method (Visual Basic)' },
  { kind: 'lambda-class', test: /^(?:<>c(?:__DisplayClass\w*)?|_Closure\$__[\w-]*)$/u, says: 'holder for small inline functions' },
  { kind: 'local-function', test: /^<([^>]*)>g__(\w+)\|/u, says: 'a function declared inside another' },
  { kind: 'lambda', test: /^(?:<([^>]*)>b__\w+|_Lambda\$__[\w-]*)$/u, says: 'an inline function' },
  { kind: 'anonymous-type', test: /^(?:<>f__AnonymousType|VB\$AnonymousType_|<>f__AnonymousDelegate)/u, says: 'a type without a name' },
  { kind: 'dynamic-site', test: /^<>o__/u, says: 'support for `dynamic`' },
  { kind: 'data', test: /^(?:<PrivateImplementationDetails>|__StaticArrayInitTypeSize=|<>y__InlineArray|<>z__ReadOnly)/u, says: 'constant data' },
  { kind: 'marker', test: /^(?:EmbeddedAttribute|Nullable(?:Context|Public Only)?Attribute|IsReadOnlyAttribute|IsUnmanagedAttribute|IsByRefLikeAttribute|RefSafetyRulesAttribute|ScopedRefAttribute|NativeIntegerAttribute|ParamCollectionAttribute|ExtensionMarkerAttribute|RequiresLocationAttribute)$/u, says: 'a marker the compiler adds' },
  { kind: 'other', test: /^<|@\d+(?:-\d+)?$|^\$/u, says: 'made by the compiler' },
];
/** Whole types generated by tools rather than typed by a person. */
export const DOTNET_GENERATED_TYPES = /(?:^|\.)(?:Properties\.(?:Resources|Settings)|My\.(?:MyApplication|MyComputer|MyProject|MySettings|Resources\..*|InternalXmlHelper)|XamlGeneratedNamespace\..*|GeneratedInternalTypeHelper|ThisAssembly|<StartupCode\$[^>]*>.*)$|^System\.Text\.RegularExpressions\.Generated\./u;

export function dotnetGenerated(name: string): { kind: (typeof DOTNET_GENERATED)[number]['kind']; says: string; /** `PushAsync` for `<PushAsync>d__0`. */ of: string | null } | null {
  for (const g of DOTNET_GENERATED) { const m = g.test.exec(name); if (m) return { kind: g.kind, says: g.says, of: m[1] || null }; }
  return null;
}

/** What a class is, by the one it builds on: `class MainWindow : Window`. `many`: what several of them are called on the map. */
export const DOTNET_ROLES: readonly { is: string; many: string; test: RegExp }[] = [
  { is: 'a window', many: 'windows', test: /^(?:System\.Windows\.(?:Forms\.Form|Window|Navigation\.NavigationWindow)|Avalonia\.Controls\.Window|Microsoft\.UI\.Xaml\.Window|Gtk\.(?:Window|Dialog)|Eto\.Forms\.(?:Form|Dialog)|Terminal\.Gui\.(?:Window|Toplevel))$/u },
  { is: 'a screen', many: 'screens', test: /^(?:System\.Windows\.Controls\.Page|(?:Microsoft\.UI|Windows\.UI)\.Xaml\.Controls\.Page|(?:Microsoft\.Maui\.Controls|Xamarin\.Forms)\.(?:ContentPage|Shell|TabbedPage|FlyoutPage|NavigationPage))$/u },
  { is: 'part of a window', many: 'parts of windows', test: /^(?:System\.Windows\.(?:Forms|Controls)\.(?:UserControl|Control|ContentControl|Panel|Button|TextBox|ListView|ListBox)|(?:Avalonia|(?:Microsoft\.UI|Windows\.UI)\.Xaml)\.Controls\.(?:UserControl|Control)|Microsoft\.Maui\.Controls\.ContentView)$/u },
  { is: 'the app itself', many: 'apps', test: /^(?:System\.Windows\.(?:Application|Forms\.ApplicationContext)|(?:Microsoft\.UI|Windows\.UI)\.Xaml\.Application|Avalonia\.Application|(?:Microsoft\.Maui\.Controls|Xamarin\.Forms)\.Application|System\.Web\.HttpApplication|Microsoft\.VisualBasic\.ApplicationServices\.WindowsFormsApplicationBase)$/u },
  { is: 'answers web requests', many: 'classes that answer web requests', test: /^(?:Microsoft\.AspNetCore\.Mvc\.(?:Controller|ControllerBase)|System\.Web\.(?:Mvc\.Controller|Http\.ApiController|Services\.WebService))$/u },
  { is: 'a web page', many: 'web pages', test: /^(?:Microsoft\.AspNetCore\.Mvc\.RazorPages\.PageModel|System\.Web\.UI\.(?:Page|UserControl|MasterPage)|Microsoft\.AspNetCore\.Components\.(?:ComponentBase|LayoutComponentBase))$/u },
  { is: 'keeps a live line to web pages', many: 'live lines to web pages', test: /^Microsoft\.AspNet(?:Core)?\.SignalR\.Hub(?:`1)?$/u },
  { is: 'runs in the background', many: 'background jobs', test: /^(?:Microsoft\.Extensions\.Hosting\.BackgroundService|System\.ServiceProcess\.ServiceBase)$/u },
  { is: 'a database', many: 'databases', test: /^(?:Microsoft\.EntityFrameworkCore|System\.Data\.Entity|System\.Data\.Linq)\.(?:DbContext|DataContext)$/u },
  { is: 'a piece of a Unity game', many: 'pieces of a Unity game', test: /^UnityEngine\.(?:MonoBehaviour|ScriptableObject|StateMachineBehaviour)$/u },
  { is: 'a game', many: 'games', test: /^Microsoft\.Xna\.Framework\.Game$/u },
  { is: 'its settings', many: 'settings', test: /^System\.Configuration\.ApplicationSettingsBase$/u },
];

/** What a program is built with, by the libraries it refers to. The first that fits says it. */
export const DOTNET_KITS: readonly { name: string; what: string; test: RegExp; /** Referring to it isn't enough: a class like this has to be used or built on. */ uses?: RegExp }[] = [
  { name: 'Unity', what: 'a game engine', test: /^UnityEngine(?:\.|$)/u },
  { name: 'MonoGame', what: 'a toolkit for games', test: /^(?:MonoGame\.Framework|Microsoft\.Xna\.Framework)/u },
  { name: 'MAUI', what: 'Microsoft’s toolkit for apps on phones and computers', test: /^Microsoft\.Maui(?:\.|$)/u },
  { name: 'Avalonia', what: 'a toolkit for windows on any system', test: /^Avalonia(?:\.|$)/u },
  { name: 'WinUI', what: 'Windows’ newest toolkit for windows and buttons', test: /^(?:Microsoft\.WinUI|Microsoft\.WindowsAppSDK)/u },
  { name: 'WPF', what: 'a Windows toolkit for windows and buttons', test: /^PresentationFramework$/u },
  { name: 'Windows Forms', what: 'a Windows toolkit for windows and buttons', test: /^System\.Windows\.Forms$/u },
  { name: 'ASP.NET', what: 'Microsoft’s toolkit for websites and web services', test: /^(?:Microsoft\.AspNetCore|System\.Web(?:\.Mvc|\.Http)?$)/u, uses: /^(?:Microsoft\.AspNetCore\.|System\.Web\.(?!HttpUtility$|Script\.Serialization\.))/u },
  { name: 'Xamarin', what: 'a toolkit for phone apps', test: /^(?:Xamarin\.|Mono\.Android$)/u },
];

/** Code that build tools add to a program: bindings to Windows, notes for the compiler, unpackers. By the start of a class's full name. */
const ADDED = /^(?:ABI\.|WinRT\.|Windows\.Win32\.|FxResources\.|XamlGeneratedNamespace\.|CompiledAvaloniaXaml|Costura\.|JetBrains\.Annotations\.|(?:std|ATL|msclr|vc\.cppcli)\.|System\.Runtime\.CompilerServices\.|System\.Diagnostics\.CodeAnalysis\.|Microsoft\.CodeAnalysis\.\w+Attribute$|ProcessedByFody$)/u;
/** Libraries that are often packed into a program's own file, by the start of their class names. */
const PACKED = /^(Newtonsoft\.Json|Mono\.(?:Cecil|Collections|Security|Options|Posix)|Microsoft\.Web\.XmlTransform|WpfAnimatedGif|NDesk\.Options|NuGet|MarkdownSharp|SharpCompress|ICSharpCode\.(?:SharpZipLib|AvalonEdit)|DeltaCompressionDotNet|log4net|NLog|Serilog|RestSharp|Dapper|AutoMapper|Polly|CommandLine|Ionic|ProtoBuf|Google\.(?:Protobuf|Apis)|Splat|Octokit|LibGit2Sharp|Microsoft\.(?:Win32\.TaskScheduler|WindowsAPICodePack|Owin|Practices|Expression|Xaml\.Behaviors)|Hardcodet|MahApps|MaterialDesignThemes|GalaSoft|CommunityToolkit|Autofac|Ninject|SimpleInjector|Castle|FluentValidation|MediatR|Humanizer|YamlDotNet|CsvHelper|HtmlAgilityPack|AngleSharp|NAudio|SharpDX|OpenTK|Sentry|Owin|SQLite|System\.Data\.SQLite|LiteDB|MessagePack|(?:Org\.)?BouncyCastle|JWT|Vestris|WixToolset|Caliburn|ReactiveUI|SkiaSharp|Avalonia|SevenZip|Hangfire|MimeKit|MailKit|Renci\.SshNet|DiffPlex|Jint|IronPython|Lucene\.Net|EPPlus|OfficeOpenXml|ClosedXML|PdfSharp|iTextSharp|QRCoder|ZXing)(?=\.)/u;

/**
 * Whose code a class is when it isn't the program's own: a library's, by name, or `the compiler` for what tools add.
 * `program`: the program's own name. A library's own file is no library packed into it.
 */
export function dotnetOwner(fullName: string, program: string): string | null {
  const mine = (root: string) => program.toLowerCase().startsWith(root.toLowerCase());
  if (ADDED.test(fullName) && !mine(fullName.split('.', 1)[0]!)) return 'the compiler';
  const library = PACKED.exec(fullName)?.[1];
  return library && !mine(library.split('.', 1)[0]!) ? library : null;
}
