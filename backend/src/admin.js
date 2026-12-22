const express = require('express');
const { timingSafeEqual } = require('node:crypto');
const { resourceQueries } = require('./data');
const router = express.Router();

function fail(message, status = 400) {
  throw Object.assign(new Error(message), { publicStatus: status });
}

router.use((req, res, next) => {
  res.set('Cache-Control', 'no-store');
  if (!process.env.ADMIN_KEY) fail('Set ADMIN_KEY on the backend first.', 503);
  const expected = Buffer.from('Bearer ' + process.env.ADMIN_KEY);
  const actual = Buffer.from(req.get('authorization') || '');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) {
    fail('Invalid admin key.', 401);
  }
  next();
});
router.use(express.json({ limit: '16kb' }));

function integer(value) {
  if (!Number.isSafeInteger(value) || value < 1) fail('Expected a positive integer.');
  return value;
}

function string(value) {
  if (typeof value !== 'string' || !value.trim() || value.length > 255) {
    fail('Text fields must contain 1–255 characters.');
  }
  return value.trim();
}

function timestamp(value) {
  if (integer(value) > 253402300799) fail('Date is outside the supported range.');
  return value;
}

function active(value) {
  if (![0, 1].includes(value)) fail('Choose active or inactive.');
  return value;
}

router.get('/overview', async (req, res) => {
  const days = req.query.days ?? '30';
  if (!['7', '30', '90'].includes(days)) fail('Choose 7, 30 or 90 days.');
  res.json(await require('./overview').overview(Number(days), configured));
});

const resources = {
  projects: {
    table: 'projects', id: 'cd_project',
    fields: { ds_project_name: string, ado_organization: string, ado_project: string }
  },
  releases: {
    table: 'ota_release', id: 'cd_release',
    fields: { cd_project: integer, version: string, ado_build_id: integer,
      artifact_name: string, published_at: timestamp, is_active: active }
  },
  credentials: {
    table: 'credential', id: 'cd_credential',
    fields: { cd_project: integer, secret_ref: string, expires_at: timestamp, is_active: active }
  }
};

function configured(ref) {
  return /^ADO_PAT(?:_[A-Z0-9_]+)?$/.test(ref) && Boolean(process.env[ref]);
}

// SQL identifiers come exclusively from the fixed resource definitions.
for (const [path, { table, id, fields }] of Object.entries(resources)) {
  const names = Object.keys(fields);
  const records = resourceQueries(table, id, names);

  router.get('/' + path, async (req, res) => {
    const rows = await records.list();
    if (path === 'credentials') {
      for (const row of rows) row.configured = configured(row.secret_ref);
    }
    res.json(rows);
  });

  async function save(req, res) {
    const values = names.map(name => fields[name](req.body?.[name]));
    if (path === 'credentials') {
      const [, ref, expiry, enabled] = values;
      if (!/^ADO_PAT(?:_[A-Z0-9_]+)?$/.test(ref)) fail('Use ADO_PAT or ADO_PAT_NAME.');
      if (enabled && !configured(ref)) fail('Configure this token in the backend environment first.');
      if (enabled && expiry <= Date.now() / 1000) fail('Choose a future expiry.');
    }
    if (req.method === 'POST') {
      return res.status(201).json(await records.insert(values));
    }
    if (!await records.update(values, integer(Number(req.params.id)))) fail('Record missing.', 404);
    res.sendStatus(204);
  }

  router.post('/' + path, save);
  router.put('/' + path + '/:id', save);
  router.delete('/' + path + '/:id', async (req, res) => {
    if (!await records.remove(integer(Number(req.params.id)))) fail('Record missing.', 404);
    res.sendStatus(204);
  });
}

router.use((err, req, res, next) => {
  if (err.publicStatus) return res.status(err.publicStatus).json({ error: err.message });
  if (err.status === 400 || err.status === 413) return res.status(err.status).json({ error: 'Invalid JSON request.' });
  if (err.code === '23503') return res.status(409).json({ error: 'Check the project ID or remove its releases and credentials first.' });
  if (err.constraint === 'projects_ds_project_name_key') {
    return res.status(409).json({ error: 'Project name already exists.' });
  }
  if (err.code === '23505') return res.status(409).json({ error: 'Duplicate entry. Only one credential per project can be active.' });
  if (err.code === '22003') return res.status(400).json({ error: 'Number outside supported range.' });
  console.error(err.code);
  res.status(500).json({ error: 'Database operation failed.' });
});

module.exports = router;
