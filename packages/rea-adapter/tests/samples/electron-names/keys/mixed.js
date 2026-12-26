const fs = require('fs');
function list() { return fs.readdirSync('a'); }
function save() { fs.writeFileSync('a', ''); }
const later = (run) => () => setTimeout(run, 10);
module.exports = {
  list,
  save: later(list),
  saveNow: save,
};
