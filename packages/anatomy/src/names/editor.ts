// What VS Code and editors like it let extensions do, in everyday words: the parts of the editor that their code uses,
// when it's started, and what it waits for. After VS Code's own documentation of its extension API.
//
// Nothing in here is a permission. An extension of these editors is a program with all the rights of whoever installed it.

export interface Feature { id: string; label: string; /** Finishes "Its code can …". */ does: string; /** A lower number says more about it. */ rank: number }
const FEATURES: [member: RegExp, id: string, label: string, does: string][] = [
  [/\.sendText$/u, 'types', 'Typing into terminals', 'type into terminals'],
  [/^env\.clipboard\.readText/u, 'clipboard-read', 'What you’ve copied', 'read what you’ve copied'],
  [/^authentication\.getSession|^authentication\.getAccounts/u, 'accounts', 'Your accounts', 'sign in with your account'],
  [/^workspace\.applyEdit|^workspace\.fs\.(?:write|delete|rename|copy|createDirectory)|^WorkspaceEdit\b|\.edit$/u, 'edits', 'Changes to files', 'change your files'],
  [/^workspace\.fs\.(?!stat|readDirectory|isWritable)|^workspace\.(?:openTextDocument|openNotebookDocument|textDocuments|findTextInFiles)|^window\.(?:activeTextEditor|visibleTextEditors)\b/u, 'files', 'Your files', 'read your files'],
  // Only their names, sizes and dates.
  [/^workspace\.fs\.|^workspace\.findFiles/u, 'finds', 'Names of files', 'look for files in your folders'],
  // Whatever you changed in them yourself.
  [/^workspace\.(?:save|saveAs|saveAll)\b/u, 'saves', 'Saving', 'save the files you have open'],
  [/^workspace\.createFileSystemWatcher/u, 'watches', 'Changes on disk', 'notice when files change'],
  [/^(?:lm\.(?:selectChatModels|sendRequest|invokeTool|computeEmbeddings)|.*\.sendRequest$)/u, 'models', 'Language models', 'ask the editor’s language models'],
  [/^(?:chat\.|lm\.register)/u, 'chat', 'The chat', 'add to the editor’s chat'],
  [/^window\.createTerminal|^window\.(?:activeTerminal|terminals)\b/u, 'terminals', 'Terminals', 'open terminals'],
  [/^window\.registerUriHandler/u, 'links', 'Links from outside', 'be opened by links on websites'],
  [/^env\.openExternal/u, 'opens', 'Your browser', 'open web pages in your browser'],
  [/^env\.machineId/u, 'machine', 'This computer’s number', 'tell this computer from others'],
  [/^window\.create(?:WebviewPanel|WebviewTextEditorInset)|^window\.register(?:WebviewViewProvider|WebviewPanelSerializer|CustomEditorProvider)/u, 'pages', 'Pages of its own', 'show pages of its own'],
  [/^workspace\.getConfiguration\.update/u, 'settings-change', 'Changes to settings', 'change the editor’s settings'],
  [/^tasks\.executeTask/u, 'tasks', 'Tasks', 'start tasks'], [/^(?:tasks\.|Task$|ShellExecution|ProcessExecution|CustomExecution)/u, 'offers-tasks', 'Tasks to pick', 'offer tasks'], [/^debug\./u, 'debugging', 'Debugging', 'start and follow debugging'], [/^tests\./u, 'tests', 'Tests', 'find and run tests'],
  [/^languages\.register|^languages\.createLanguageStatusItem/u, 'languages', 'Help with code', 'suggest, explain and change code while you write'], [/^languages\.createDiagnosticCollection/u, 'problems', 'Problems in code', 'mark problems in your code'],
  [/^scm\./u, 'scm', 'Version control', 'show what changed in version control'], [/^comments\./u, 'comments', 'Comments', 'show comments next to code'], [/^notebooks\.|^workspace\.registerNotebookSerializer/u, 'notebooks', 'Notebooks', 'open and run notebooks'],
  [/^authentication\.register/u, 'signing-in', 'A way to sign in', 'offer other extensions a way to sign in'], [/^workspace\.register(?:FileSystem|TextDocumentContent|RemoteAuthorityResolver)Provider/u, 'file-systems', 'Files of its own', 'show files that aren’t on your disk'],
  [/^extensions\.(?:getExtension|all)/u, 'extensions', 'Other extensions', 'work with other extensions'], [/^env\.clipboard\.writeText/u, 'clipboard-write', 'The clipboard', 'put something in the clipboard'],
  [/^window\.(?:createTreeView|registerTreeDataProvider)/u, 'views', 'Lists in the sidebar', 'show lists in the sidebar'], [/^workspace\.getConfiguration/u, 'settings', 'Settings', 'look at settings'],
  [/^window\.(?:show(?:Information|Warning|Error)Message|showQuickPick|showInputBox|showOpenDialog|showSaveDialog|createQuickPick|createInputBox|withProgress|createStatusBarItem|createOutputChannel|setStatusBarMessage|showTextDocument)/u, 'asks', 'Messages and questions', 'show messages and ask you things'],
];
/** Null for what says nothing about an extension, such as `Position`. */
export function featureOf(member: string): Feature | null { const i = FEATURES.findIndex(([is]) => is.test(member)); return i < 0 ? null : { id: FEATURES[i]![1], label: FEATURES[i]![2], does: FEATURES[i]![3], rank: i }; }
/** What stands in brackets behind a member: whose account, which view. */
export const givenIn = (member: string): string | null => /\(([^()]+)\)$/u.exec(member)?.[1] ?? null;

/** What its code does that any program could, by what the reader calls it. */
export const computerWords = (member: string): string => (member === 'eval' ? 'Runs text as code' : member === 'download and run' ? 'Downloads a script and runs it' : `Names ${givenIn(member) ?? 'a place'}, where keys are kept`);

/** What a single function does, to finish "That code …". A lower number says more about what a command is for. */
const DOES: [RegExp, string, number][] = [
  [/\.sendText$/u, 'types into a terminal', 1], [/^window\.createTerminal/u, 'opens a terminal', 2], [/^env\.clipboard\.readText/u, 'reads what you’ve copied', 1], [/^env\.clipboard\.writeText/u, 'puts something in the clipboard', 2],
  [/^workspace\.fs\.delete/u, 'deletes files', 1], [/^workspace\.fs\.(?:writeFile|copy|rename)/u, 'writes files', 1], [/^workspace\.fs\.createDirectory/u, 'makes a folder', 3], [/^workspace\.applyEdit|\.edit$/u, 'changes your files', 1], [/^WorkspaceEdit\.\w/u, 'changes your files', 2],
  [/^workspace\.fs\.readFile/u, 'reads files', 2], [/^workspace\.findFiles|^workspace\.fs\.readDirectory/u, 'looks for files', 3], [/^workspace\.(?:save|saveAs|saveAll)\b/u, 'saves the files you have open', 3], [/^workspace\.open\w*Document/u, 'opens a file', 3], [/^window\.showTextDocument/u, 'shows a file', 3], [/^workspace\.fs\./u, 'looks at files', 4],
  [/^(?:lm\.|.*\.sendRequest$)/u, 'asks a language model', 1], [/^env\.openExternal/u, 'opens a web page in your browser', 2], [/^window\.create(?:WebviewPanel)/u, 'shows a page of its own', 2], [/^workspace\.getConfiguration\.update/u, 'changes a setting', 2],
  [/^tasks\.executeTask/u, 'starts a task', 1], [/^debug\.start/u, 'starts debugging', 1], [/^window\.showOpenDialog|^window\.showSaveDialog/u, 'asks you for a file', 2], [/^window\.showInputBox/u, 'asks you for some text', 3], [/^window\.(?:showQuickPick|createQuickPick)/u, 'asks you to pick something', 3],
  [/^window\.withProgress/u, 'shows how far it is', 5], [/^window\.show(?:Information|Warning|Error)Message/u, 'shows a message', 4], [/^extensions\.getExtension/u, 'works with another extension', 3], [/^languages\.createDiagnosticCollection/u, 'marks problems in your code', 3],
  [/^window\.activeTextEditor|^window\.visibleTextEditors/u, 'looks at the file you’re in', 4], [/^workspace\.getConfiguration/u, 'looks at settings', 6],
];
export function doingOf(member: string): { does: string; rank: number } | null {
  const account = /^authentication\.getSession/u.test(member) ? givenIn(member) : null;
  if (account !== null || /^authentication\.getSession/u.test(member)) return { does: `signs in with your ${account ? `${accountName(account)} ` : ''}account`, rank: 1 };
  const found = DOES.find(([is]) => is.test(member));
  return found ? { does: found[1], rank: found[2] } : null;
}
export const accountName = (id: string): string => ({ github: 'GitHub', 'github-enterprise': 'GitHub Enterprise', microsoft: 'Microsoft', gitlab: 'GitLab', 'microsoft-sovereign-cloud': 'Microsoft' })[id] ?? id;

/** What it waits for, to finish "when …". */
const EVENTS: Record<string, string> = {
  activate: 'it starts',
  'workspace.onDidSaveTextDocument': 'you save a file', 'workspace.onWillSaveTextDocument': 'you’re about to save a file', 'workspace.onDidChangeTextDocument': 'you type in a file', 'workspace.onDidOpenTextDocument': 'you open a file', 'workspace.onDidCloseTextDocument': 'you close a file',
  'window.onDidChangeActiveTextEditor': 'you switch to another file', 'window.onDidChangeVisibleTextEditors': 'you switch to another file', 'window.onDidChangeTextEditorSelection': 'you move the cursor or select something', 'window.onDidChangeTextEditorVisibleRanges': 'you scroll in a file',
  'window.onDidChangeWindowState': 'you come to the editor or leave it', 'window.onDidChangeActiveColorTheme': 'you pick other colors', 'workspace.onDidChangeConfiguration': 'settings change', 'workspace.onDidChangeWorkspaceFolders': 'you open or close folders', 'workspace.onDidGrantWorkspaceTrust': 'you say that you trust a folder',
  'workspace.onDidCreateFiles': 'you make files', 'workspace.onDidDeleteFiles': 'you delete files', 'workspace.onDidRenameFiles': 'you rename files', 'workspace.onWillCreateFiles': 'you’re about to make files', 'workspace.onWillDeleteFiles': 'you’re about to delete files', 'workspace.onWillRenameFiles': 'you’re about to rename files',
  'workspace.createFileSystemWatcher.onDidChange': 'a file on the disk changes', 'workspace.createFileSystemWatcher.onDidCreate': 'a file appears on the disk', 'workspace.createFileSystemWatcher.onDidDelete': 'a file is gone from the disk',
  'workspace.onDidOpenNotebookDocument': 'you open a notebook', 'workspace.onDidChangeNotebookDocument': 'you change a notebook', 'workspace.onDidSaveNotebookDocument': 'you save a notebook', 'workspace.onDidCloseNotebookDocument': 'you close a notebook', 'window.onDidChangeActiveNotebookEditor': 'you switch to another notebook',
  'window.onDidOpenTerminal': 'you open a terminal', 'window.onDidCloseTerminal': 'you close a terminal', 'window.onDidChangeActiveTerminal': 'you switch terminals', 'window.onDidWriteTerminalData': 'a terminal shows something', 'window.onDidStartTerminalShellExecution': 'you run something in a terminal', 'window.onDidEndTerminalShellExecution': 'something you ran in a terminal ends',
  'debug.onDidStartDebugSession': 'debugging starts', 'debug.onDidTerminateDebugSession': 'debugging ends', 'debug.onDidChangeActiveDebugSession': 'debugging goes on elsewhere', 'debug.onDidChangeBreakpoints': 'you set or remove a breakpoint', 'debug.onDidReceiveDebugSessionCustomEvent': 'a debugger says something',
  'tasks.onDidStartTask': 'a task starts', 'tasks.onDidEndTask': 'a task ends', 'tasks.onDidStartTaskProcess': 'a task starts', 'tasks.onDidEndTaskProcess': 'a task ends', 'extensions.onDidChange': 'extensions are added or removed', 'authentication.onDidChangeSessions': 'you sign in or out somewhere',
  'languages.onDidChangeDiagnostics': 'problems in your code appear or go', 'env.onDidChangeTelemetryEnabled': 'you switch usage statistics on or off', 'window.tabGroups.onDidChangeTabs': 'you open or close tabs', 'lm.onDidChangeChatModels': 'other language models are there', 'window.onDidChangeTextEditorOptions': 'you change how a file is shown',
};
/** Null for one that people don't notice, or that's only about a window of the extension's own. */
export const eventWords = (member: string): string | null => (Object.hasOwn(EVENTS, member) ? EVENTS[member]! : null);

const LANGUAGES: Record<string, string> = { javascript: 'JavaScript', typescript: 'TypeScript', javascriptreact: 'JavaScript', typescriptreact: 'TypeScript', python: 'Python', json: 'JSON', jsonc: 'JSON', html: 'HTML', css: 'CSS', scss: 'SCSS', less: 'Less', markdown: 'Markdown', cpp: 'C++', c: 'C', csharp: 'C#', java: 'Java', go: 'Go', rust: 'Rust', php: 'PHP', ruby: 'Ruby', yaml: 'YAML', xml: 'XML', sql: 'SQL', shellscript: 'shell script', dockerfile: 'Dockerfile', plaintext: 'text', vue: 'Vue', svelte: 'Svelte', latex: 'LaTeX', lua: 'Lua', swift: 'Swift', kotlin: 'Kotlin', dart: 'Dart', r: 'R', julia: 'Julia', powershell: 'PowerShell' };
/** `always`: whenever the editor itself starts, or right after that. */
export interface Start { words: string; always: boolean }
/** What makes the editor start it, to finish "when …". Null for what isn't known here. */
export function startOf(event: string): Start | null {
  const [name = '', ...rest] = event.split(':');
  const of = rest.join(':');
  const when = (words: string, always = false): Start => ({ words, always });
  switch (name) {
    case '*': return when('the editor starts', true);
    case 'onStartupFinished': return when('the editor has started', true);
    case 'onLanguage': { const language = LANGUAGES[of] ?? of; return when(of ? `you open ${/^(?:[aeiou]|html|xml|sql|scss|svg|mdx|r$)/iu.test(language) ? 'an' : 'a'} ${language} file` : 'you open a file in any language'); }
    case 'workspaceContains': return when(`you open a folder with ${of.replace(/^\*\*\//u, '')} in it`);
    case 'onCommand': return when('you pick one of its commands');
    case 'onView': case 'onWebviewPanel': case 'onCustomEditor': case 'onWalkthrough': case 'onRenderer': return when('you look at one of its views');
    case 'onDebug': case 'onDebugResolve': case 'onDebugInitialConfigurations': case 'onDebugDynamicConfigurations': case 'onDebugAdapterProtocolTracker': return when('you start debugging');
    case 'onUri': return when('a link outside of the editor opens it');
    case 'onOpenExternalUri': return when('you follow a link');
    case 'onFileSystem': case 'onEditSession': case 'onSearch': return when('you open files of a special kind');
    case 'onAuthenticationRequest': return when('something asks you to sign in');
    case 'onTaskType': return when(`somebody looks for ${of ? `${of} ` : ''}tasks`);
    case 'onNotebook': case 'onNotebookSerializer': return when('you open a notebook');
    case 'onChatParticipant': case 'onLanguageModelTool': case 'onLanguageModelChat': case 'onLanguageModelChatProvider': case 'onMcpCollection': case 'onLanguageModelAccess': return when('you use the chat');
    case 'onTerminal': case 'onTerminalProfile': case 'onTerminalShellIntegration': case 'onTerminalCompletionsRequested': case 'onTerminalQuickFixRequest': return when('you use a terminal');
    case 'onTunnel': return when('you forward a port');
    default: return null;
  }
}

/** What else an extension adds to the editor: one of them, and several. */
export const BRINGS: Record<string, readonly [one: string, many: string]> = {
  themes: ['color theme', 'color themes'], iconThemes: ['set of file icons', 'sets of file icons'], productIconThemes: ['set of icons', 'sets of icons'], languages: ['language', 'languages'], grammars: ['way to color code', 'ways to color code'], snippets: ['set of snippets', 'sets of snippets'],
  debuggers: ['debugger', 'debuggers'], taskDefinitions: ['kind of task', 'kinds of tasks'], customEditors: ['editor of its own', 'editors of its own'], notebooks: ['kind of notebook', 'kinds of notebooks'], authentication: ['way to sign in', 'ways to sign in'],
  chatParticipants: ['chat assistant', 'chat assistants'], languageModelTools: ['tool for language models', 'tools for language models'], mcpServerDefinitionProviders: ['source of MCP servers', 'sources of MCP servers'], walkthroughs: ['guided tour', 'guided tours'], localizations: ['translation', 'translations'],
  keybindings: ['shortcut', 'shortcuts'], views: ['view', 'views'],
};
