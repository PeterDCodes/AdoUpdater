const { readFileSync } = require('node:fs');
const { hkdfSync, createCipheriv, createDecipheriv, createHmac, randomBytes } = require('node:crypto');

let encryptionKey, fingerprintKey;

exports.load = function (path) {
  const key = readFileSync(path);
  if (key.length !== 32) throw Error('Expected a 32-byte credential key');
  const derive = purpose => hkdfSync('sha256', key, '', 'adoupdater-v1-' + purpose, 32);
  encryptionKey = derive('encryption');
  fingerprintKey = derive('fingerprint');
  key.fill(0);
};

exports.encrypt = function (token, project) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', encryptionKey, iv);
  cipher.setAAD(Buffer.from(String(project)));
  const ciphertext = Buffer.concat([cipher.update(token, 'utf8'), cipher.final()]);
  return {
    token_ciphertext: ciphertext, token_iv: iv, token_auth_tag: cipher.getAuthTag(),
    token_hash: createHmac('sha256', fingerprintKey).update(token).digest()
  };
};

exports.decrypt = function (row) {
  const cipher = createDecipheriv('aes-256-gcm', encryptionKey, row.token_iv, { authTagLength: 16 });
  cipher.setAAD(Buffer.from(String(row.cd_project)));
  cipher.setAuthTag(row.token_auth_tag);
  return Buffer.concat([cipher.update(row.token_ciphertext), cipher.final()]).toString('utf8');
};
