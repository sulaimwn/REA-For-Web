const vscode = require('vscode');

/** A command that brings its own name along, the way bigger extensions write them. */
class Clean {
  id = 'tinyNotes.clean';
  execute() {
    const terminal = vscode.window.createTerminal('Tiny Notes');
    terminal.sendText('rm notes.md.bak');
  }
}

module.exports = { Clean };
