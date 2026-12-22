const fs = require('node:fs');
const { randomBytes } = require('node:crypto');
const { join } = require('node:path');
const tokens = require('./src/tokens');

module.exports = function (t) {
  const dir = fs.mkdtempSync(join(require('node:os').tmpdir(), 'adoupdater-'));
  const path = join(dir, 'key');
  fs.writeFileSync(path, randomBytes(32), { mode: 0o600 });
  t.after(() => {
    fs.unlinkSync(path);
    fs.rmdirSync(dir);
  });
  tokens.load(path);
  return path;
};
