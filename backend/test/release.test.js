const { test } = require('node:test');
const assert = require('node:assert/strict');
const data = require('../src/data');

test('release lookup identifies Azure failures without logging credentials', async t => {
  process.env.TEST_RELEASE_PAT = 'private-token';
  t.after(() => delete process.env.TEST_RELEASE_PAT);
  const lookup = t.mock.method(data, 'latestRelease', async () => ({
    cd_project: 42, ado_organization: 'org', ado_project: 'project', ado_build_id: 42,
    artifact_name: 'drop', secret_ref: 'TEST_RELEASE_PAT', version: '1'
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
  t.mock.method(global, 'fetch', async () => responses.shift());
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
