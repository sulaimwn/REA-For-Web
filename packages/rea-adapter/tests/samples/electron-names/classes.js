const fs = require('fs');

class Log {
  push(line) { fs.appendFileSync('log', line); }
  stream() { return { push() {}, write(line) { this.push(line); } }; }
}
class Files {
  static open() { return fs.openSync('a'); }
  open() { return fs.opendirSync('a'); }
}
module.exports = { Log, Files };
