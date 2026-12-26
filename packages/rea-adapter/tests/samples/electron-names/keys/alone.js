const fs = require('fs');
const save = () => fs.writeFileSync('a', '');
const list = () => fs.readdirSync('a');
module.exports = { save, list };
