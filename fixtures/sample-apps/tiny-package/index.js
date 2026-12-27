// What other code gets: four functions and a number.
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { format } = require('./lib/format');

const NOTES = path.join(os.homedir(), '.tiny-notes');

function add(text) {
  fs.appendFileSync(NOTES, `${format(text)}\n`);
}

function list() {
  return fs.existsSync(NOTES) ? fs.readFileSync(NOTES, 'utf8').split('\n').filter(Boolean) : [];
}

async function share(id) {
  const answer = await fetch('https://notes.example.net/api/share', {
    method: 'POST',
    headers: { authorization: `Bearer ${process.env.TINY_NOTES_TOKEN}` },
    body: list()[id],
  });
  return answer.json();
}

/** Which editor that is depends on the computer. */
const edit = () => spawn(process.env.EDITOR, [NOTES], { stdio: 'inherit' });

module.exports = { add, list, share, edit, version: 1 };
