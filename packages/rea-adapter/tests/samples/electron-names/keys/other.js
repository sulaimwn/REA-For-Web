const fs = require('fs');
const known = {};
function get(name) { return fs.readFileSync(name); }
const cached = (name) => known[name];
module.exports = { get: cached, rawGet: get };
