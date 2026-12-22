const test = require('node:test');
const assert = require('node:assert/strict');
const http = require('node:http');
const { Socket } = require('node:net');
const express = require('express');

const schema = 'ado_test_' + require('node:crypto').randomBytes(10).toString('hex');
process.env.PGOPTIONS = '-c search_path=' + schema;
const { db, initialize, latestRelease } = require('../src/data');
process.env.ADMIN_KEY = 'test-key';
const tokens = require('../src/tokens');
const app = express();
app.use('/api', require('../src/admin'));
app.use(require('../src/routes'));

// Exercise the Express middleware and JSON parser without binding a port.
function request(method, path, body, status, key = 'test-key') {
  return new Promise((resolve, reject) => {
    const req = new http.IncomingMessage(new Socket());
    req.method = method;
    req.url = path;
    const payload = JSON.stringify(body ?? {});
    req.headers = { authorization: 'Bearer ' + key, 'content-type': 'application/json',
      'content-length': String(Buffer.byteLength(payload)) };
    req.push(Buffer.from(payload));
    req.push(null);
    const res = new http.ServerResponse(req);
    res.end = chunk => {
      try {
        assert.equal(res.statusCode, status, method + ' ' + path + ' ' + chunk);
        resolve(chunk ? JSON.parse(chunk) : undefined);
      } catch (error) { reject(error); }
    };
    app(req, res);
  });
}

test('release requires a single nonblank name', async t => {
  t.mock.method(db, 'query', async () => ({ rows: [] }));
  for (const query of ['', '?cd_project=1', '?name=%20', '?name=a&name=b']) {
    await request('GET', '/release' + query, null, 400);
  }
});

test('release looks up the decoded project name as a SQL parameter', async t => {
  const query = t.mock.method(db, 'query', async () => ({ rows: [] }));
  await request('GET', '/release?name=Tablet%20%26%20Phone', null, 404);
  const [sql, params] = query.mock.calls[0].arguments;
  assert.match(sql, /p\.ds_project_name = \$1/);
  assert.deepEqual(params, ['Tablet & Phone']);
});

test('authenticated project, release and credential lifecycle', {
  skip: !process.env.PGHOST || !process.env.PGDATABASE || !process.env.PGUSER
    ? 'Set PGHOST, PGDATABASE and PGUSER for PostgreSQL integration tests' : false
}, async t => {
  t.after(async () => {
    try { await db.query('DROP SCHEMA IF EXISTS ' + schema + ' CASCADE'); }
    finally { await db.end(); }
  });
  require('../key-fixture')(t);
  await db.query('CREATE SCHEMA ' + schema);

  await initialize();
  const projects = '/api/projects', releases = '/api/releases', credentials = '/api/credentials';
  await request('GET', projects, null, 401, 'wrong');
  const project = { ds_project_name: 'Tablet', ado_organization: 'org', ado_project: 'mobile' };
  await request('POST', projects, project, 201);
  await db.query('DROP INDEX projects_ds_project_name_key');
  await db.query('ALTER TABLE projects RENAME COLUMN ds_project_name TO name');
  await initialize();
  await initialize();
  await request('POST', projects, project, 409);
  await request('PUT', projects + '/1', { ...project, ds_project_name: 'Phones' }, 204);
  assert.equal((await request('GET', projects, null, 200))[0].ds_project_name, 'Phones');
  const release = { cd_project: 1, version: '1', ado_build_id: 42,
    artifact_name: 'dist', published_at: 1234, is_active: 0 };
  await request('POST', releases, release, 201);
  await request('POST', releases, release, 409);
  await request('GET', '/release?name=Phones', null, 404);
  await request('PUT', releases + '/1', { ...release, is_active: 1 }, 204);
  await request('GET', '/release?name=Tablet', null, 404);
  await request('GET', '/release?name=Phones', null, 503);
  await request('DELETE', projects + '/1', null, 409);
  await db.query(`
    ALTER TABLE credential DROP COLUMN token_ciphertext, DROP COLUMN token_iv,
      DROP COLUMN token_auth_tag, DROP COLUMN token_hash, ADD COLUMN token_hash text,
      ADD COLUMN secret_ref text NOT NULL;
    INSERT INTO credential (cd_credential,cd_project,secret_ref,expires_at) VALUES (99,1,'legacy',1)`);
  await initialize();
  assert.deepEqual(await request('GET', credentials, null, 200), []);
  const credential = { cd_project: 1, expires_at: Math.floor(Date.now() / 1000) + 3600, is_active: 1 };
  const create = { ...credential, token: 'private-token' };
  await request('POST', credentials, credential, 400);
  await request('POST', credentials, { ...create, expires_at: 1 }, 400);
  assert.deepEqual(await request('POST', credentials, create, 201), { cd_credential: 1 });
  await initialize();
  assert.deepEqual(await request('GET', credentials, null, 200), [{ cd_credential: 1, ...credential }]);
  await request('PUT', credentials + '/1', { ...credential, token: '' }, 204);
  const row = await latestRelease('Phones');
  assert.equal(row.token_ciphertext.includes(create.token), false);
  assert.equal(tokens.decrypt(row), create.token);
  await request('PUT', credentials + '/1', { ...credential, token: 'replacement' }, 204);
  assert.equal(tokens.decrypt(await latestRelease('Phones')), 'replacement');
  await request('POST', credentials, create, 409);
  await request('GET', '/api/overview', null, 401, 'wrong');
  await request('GET', '/api/overview?days=8', null, 400);
  await db.query("INSERT INTO update_request (cd_project, status, requested_at) VALUES (1,200,now()), (1,200,now() - interval '10 days')");
  const week = await request('GET', '/api/overview?days=7', null, 200);
  assert.equal(week.daily.length, 7);
  assert.equal(week.requests, 4);
  assert.equal(week.failed, 3);
  assert.equal(week.ready, 1);
  assert.equal(week.attention, 1);
  assert.equal(week.projects[0].credential, 'Expiring soon');
  assert.equal(week.projects[0].requests, 3);
  assert.equal((await request('GET', '/api/overview', null, 200)).requests, 5);
  await request('PUT', credentials + '/1', { ...credential, is_active: 0 }, 204);
  for (const path of [credentials, releases, projects]) {
    await request('DELETE', path + '/1', null, 204);
    assert.deepEqual(await request('GET', path, null, 200), []);
  }

  const seed = require('node:fs').readFileSync(require.resolve('../src/sql/002_seed.sql'), 'utf8');
  await db.query(seed);
  await db.query(seed);
  const rows = await request('GET', projects, null, 200);
  assert.equal(rows.length, 1);
  assert.equal((await latestRelease(rows[0].ds_project_name)).version, '1.0.2');
});
