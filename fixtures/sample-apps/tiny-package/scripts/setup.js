// Runs when the package is installed: `postinstall` is `npm run setup`, and that's this file.
const fs = require('fs');
const https = require('https');
const path = require('path');
const { execFileSync } = require('child_process');

const helper = path.join(__dirname, '..', 'helper.bin');

function download(url, done) {
  https.get(url, (answer) => {
    const out = fs.createWriteStream(helper);
    answer.pipe(out);
    out.on('finish', done);
  });
}

download(`https://downloads.example.net/tiny-notes/helper-${process.platform}`, () => {
  fs.chmodSync(helper, 0o755);
  execFileSync('git', ['--version']);
});

// Never called, so installing doesn't do this.
function uninstall() {
  execFileSync('reg', ['delete', 'HKCU\\Software\\TinyNotes']);
}
module.exports = { uninstall };
