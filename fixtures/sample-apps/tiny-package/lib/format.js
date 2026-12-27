const pc = require('picocolors');

// Nothing in here gets at the computer.
exports.format = (text) => `${pc.dim(new Date().toISOString())} ${text.trim()}`;
