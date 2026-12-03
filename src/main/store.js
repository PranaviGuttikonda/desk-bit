const fs = require('fs');
const path = require('path');

/**
 * Small JSON file store kept in the app's userData folder.
 *
 * Given: a file path and default values.
 * Approach: read once at startup, keep the data in memory, and write the whole
 * file back (debounced) whenever something changes.
 */
class Store {
  constructor(file, defaults) {
    this.file = file;
    this.data = { ...defaults, ...Store.read(file) };
    this.timer = null;
  }

  static read(file) {
    try {
      return JSON.parse(fs.readFileSync(file, 'utf8'));
    } catch {
      return {};
    }
  }

  get(key) {
    return this.data[key];
  }

  set(key, value) {
    this.data[key] = value;
    this.scheduleWrite();
  }

  scheduleWrite() {
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.flush(), 200);
  }

  flush() {
    clearTimeout(this.timer);
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    fs.writeFileSync(this.file, JSON.stringify(this.data, null, 2));
  }
}

module.exports = { Store };
