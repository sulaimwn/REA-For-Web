const fs = require('fs');
module.exports = {
  files: {
    save() { fs.writeFileSync('a', ''); },
  },
  save() { fs.fsyncSync(1); },
};
