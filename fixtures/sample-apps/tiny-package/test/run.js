// Nothing that somebody installs loads this.
const { execSync } = require('child_process');
execSync('docker run --rm tiny-notes-test');
