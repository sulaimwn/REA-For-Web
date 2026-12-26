const fs = require('fs');
const path = require('path');

const logged = (run) => (...given) => { console.log('asked'); return run(...given); };
function save(_event, text) { fs.writeFileSync('shared', text); }

exports.save = save;
exports.clear = logged(() => fs.rmSync('shared'));
exports.names = ['a', 'b'].map((name) => path.basename(name));
exports.places = { join: path.join('a', 'b') };
