// Tiny Notes for VS Code: every command does one thing that a reader has to find.
const vscode = require('vscode');
const { execFile } = require('node:child_process');
const { Clean } = require('./clean.js');
const { share } = require('./share.js');

function run(program, args) {
  return new Promise((done, fail) => { execFile(program, args, (error, out) => (error ? fail(error) : done(out))); });
}

async function history() {
  const file = vscode.window.activeTextEditor?.document.uri.fsPath;
  const out = await run('git', ['log', '--oneline', '--', file]);
  await vscode.window.showQuickPick(out.split('\n'));
}

async function add(context) {
  const text = await vscode.window.showInputBox({ prompt: 'What’s on your mind?' });
  if (!text) return;
  const [folder] = vscode.workspace.workspaceFolders ?? [];
  await vscode.workspace.fs.writeFile(vscode.Uri.joinPath(folder.uri, 'notes.md'), Buffer.from(text));
  await context.globalState.update('tinyNotes.last', Date.now());
}

function activate(context) {
  const commands = [new Clean()];
  for (const command of commands) context.subscriptions.push(vscode.commands.registerCommand(command.id, () => command.execute()));
  context.subscriptions.push(
    vscode.commands.registerCommand('tinyNotes.add', () => add(context)),
    vscode.commands.registerCommand('tinyNotes.share', () => share(context)),
    vscode.commands.registerCommand('tinyNotes.history', history),
    vscode.window.registerTreeDataProvider('tinyNotes.list', { getChildren: () => [], getTreeItem: (x) => x }),
    vscode.workspace.onDidSaveTextDocument((document) => { if (document.languageId === 'markdown') share(context); }),
    vscode.workspace.onDidChangeTextDocument(() => { context.workspaceState.update('tinyNotes.typed', true); }),
  );
}

module.exports = { activate };
