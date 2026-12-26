const Store = require('electron-store');
const store = new Store();
module.exports = {
  get() { return store.store; },
  reset() { return 1; },
};
