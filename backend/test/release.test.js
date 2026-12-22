const { test } = require('node:test');
const assert = require('node:assert/strict');
const data = require('../src/data');

test('release lookup identifies Azure failures without logging credentials', async t => {
  require('../key-fixture')(t);
  const lookup = t.mock.method(data, 'latestRelease', async () => ({
    cd_project: 42, ado_organization: 'org', ado_project: 'project', ado_build_id: 42,
    artifact_name: 'drop', ...require('../src/tokens').encrypt('private-token', 42), version: '1'
  }));
  const { getRelease } = require('../src/helpers');
  const warn = t.mock.method(console, 'warn', () => {});
  const responses = [
    Response.json({ message: 'TF12345: private-token', typeKey: 'BuildException' }, { status: 400 }),
    new Response('private-token', { status: 401 }),
    Response.json({ definition: { id: 7 } }),
    new Response('private-token', { status: 404 }),
    Response.json({ definition: { id: 7 } }),
    Response.json({ signedContent: { url: 'https://example.org/private' } })
  ];
  t.mock.method(global, 'fetch', async (_, options) => {
    assert.equal(options.headers.Authorization, 'Basic ' + Buffer.from(':private-token').toString('base64'));
    return responses.shift();
  });
  for (const [stage, status] of [['build', 400], ['build', 401], ['artifact', 404]]) {
    const result = await getRelease('Tier1 Android Tablet');
    assert.equal(result.status, 502);
    const args = warn.mock.calls.at(-1).arguments;
    if (status === 400) {
      assert.equal(args[1].azureCode, 'TF12345');
      assert.equal(args[1].azureType, 'BuildException');
    }
    assert.equal(args[1].stage, stage);
    assert.equal(args[1].status, status);
    assert.doesNotMatch(JSON.stringify([result, args]), /private-token/);
  }
  assert.deepEqual((await getRelease('Tier1 Android Tablet')).body, {
    cd_project: 42, version: '1', url: 'https://example.org/private'
  });
  assert.deepEqual(lookup.mock.calls.at(-1).arguments, ['Tier1 Android Tablet']);
  assert.equal(warn.mock.callCount(), 3);
});

test('authenticated encryption binds project, key and ciphertext', t => {
  const tokens = require('../src/tokens');
  const key = require('../key-fixture')(t);
  const row = { cd_project: 1, ...tokens.encrypt('private-token', 1) };
  const second = tokens.encrypt('private-token', 1);
  assert.notDeepEqual(row.token_iv, second.token_iv);
  assert.deepEqual(row.token_hash, second.token_hash);
  assert.throws(() => tokens.decrypt({ ...row, cd_project: 2 }));
  require('../key-fixture')(t);
  assert.throws(() => tokens.decrypt(row));
  tokens.load(key);
  assert.equal(tokens.decrypt(row), 'private-token');
  row.token_ciphertext[0] ^= 1;
  assert.throws(() => tokens.decrypt(row));
  assert.throws(() => tokens.load(key + '.missing'));
  assert.throws(() => tokens.load(__filename));
});
