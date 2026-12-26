var fs = require('fs');
function save() { fs.writeFileSync('a', ''); }
function list() { return fs.readdirSync('a'); }
module.exports = {
  save: save,
  list: list
};
