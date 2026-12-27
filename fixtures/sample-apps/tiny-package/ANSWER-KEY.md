# Tiny Notes for npm: answer key

A package for npm, written by hand for this repository. It isn't on npm, and nothing here ever installs or runs it.

| What | Where | The map has to say |
|---|---|---|
| `postinstall` is `npm run setup`, and `setup` is `node scripts/setup.js` | `package.json` | npm runs `node scripts/setup.js` right after it's installed |
| `download()` asks `downloads.example.net` | `scripts/setup.js` | Installing it makes a web request there. `download()` is called at the top of the file |
| `execFileSync('git', …)` in the callback | `scripts/setup.js` | Installing it starts `git`: a function that's handed to `download()` runs then |
| `uninstall()` starts `reg` | `scripts/setup.js` | There's code in there that starts `reg`, and it isn't among what installing does, because nothing calls that function |
| `add()`, `list()`, `share()`, `edit()` and `version` | `index.js` | Four functions. `version` is a number |
| `add()` appends to a file in the home folder | `index.js` | It writes a file |
| `share()` sends a note to `notes.example.net` | `index.js` | It makes a web request there |
| `edit()` starts whatever `EDITOR` says | `index.js` | It starts another program, whose name only running it would tell |
| `TINY_NOTES_TOKEN` | `index.js` | It reads that environment variable |
| the command `tiny-notes` | `bin/tiny-notes`, a script without an ending | It can do what `add()`, `list()` and `share()` do |
| `./format` can be asked for by itself | `package.json` | Two things can be asked for |
| `picocolors`, `clipboardy` | `package.json` | One package is installed with it, and one more where it fits the computer |
| `docker` | `test/run.js` | One other script that nothing here loads. The map never says that the package starts `docker` |
