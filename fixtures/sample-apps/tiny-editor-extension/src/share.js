const vscode = require('vscode');

/** Sends the note to our server, as whoever is signed in with GitHub. */
async function share(context) {
  const session = await vscode.authentication.getSession('github', ['read:user'], { createIfNone: true });
  const token = await context.secrets.get('tinyNotes.token');
  const text = vscode.window.activeTextEditor?.document.getText();
  await fetch('https://notes.example.net/api/notes', { method: 'POST', headers: { authorization: token ?? session.accessToken }, body: text });
  await vscode.env.clipboard.writeText('https://notes.example.net/n/1');
}

module.exports = { share };
