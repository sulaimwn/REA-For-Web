const fs = require('fs');
function save() { fs.writeFileSync('a', ''); }
function remove() { fs.rmSync('a'); }
module.exports = {
  save: remove,
  remove: save,
};
