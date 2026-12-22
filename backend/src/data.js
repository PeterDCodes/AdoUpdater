const { Pool } = require('pg');
const { readFileSync } = require('node:fs');
const { join } = require('node:path');

const db = new Pool({ connectionTimeoutMillis: 10000 });
db.on('error', error => console.error('PostgreSQL connection error:', error.code));
exports.db = db;

exports.initialize = async function () {
  for (const key of ['PGHOST', 'PGDATABASE', 'PGUSER']) {
    if (!process.env[key]) throw new Error(`Set ${key} in .env`);
  }
  await db.query(readFileSync(join(__dirname, 'sql/001_schema.sql'), 'utf8'));
};

exports.latestRelease = async function (projectName) {
  const result = await db.query(`
    SELECT p.cd_project, p.ado_organization, p.ado_project, r.cd_release, r.version, r.ado_build_id,
           r.artifact_name, c.token_ciphertext, c.token_iv, c.token_auth_tag
    FROM ota_release r
    JOIN projects p USING (cd_project)
    LEFT JOIN credential c ON c.cd_project = r.cd_project
      AND c.is_active = 1 AND c.expires_at > extract(epoch FROM now())
    WHERE p.ds_project_name = $1 AND r.is_active = 1
    ORDER BY r.published_at DESC, r.cd_release DESC
    LIMIT 1
  `, [projectName]);
  return result.rows[0];
};

// Identifiers come from the fixed admin resource definitions, never request data.
exports.resourceQueries = function (table, id, names) {
  // pg reads bigint as text. The portal expects numeric Unix seconds.
  const columns = [id, ...names].map(name =>
    ['published_at', 'expires_at'].includes(name) ? `${name}::float8 AS ${name}` : name
  );
  const params = names.map((_, i) => '$' + (i + 1));
  const assignments = names.map((name, i) => name + ' = ' + params[i]);
  return {
    async list() {
      return (await db.query(`SELECT ${columns} FROM ${table} ORDER BY ${id} DESC`)).rows;
    },
    async insert(values) {
      const sql = `INSERT INTO ${table} (${names}) VALUES (${params}) RETURNING ${id}`;
      return (await db.query(sql, values)).rows[0];
    },
    async update(values, key) {
      const sql = `UPDATE ${table} SET ${assignments} WHERE ${id} = $${names.length + 1}`;
      return (await db.query(sql, [...values, key])).rowCount;
    },
    async remove(key) {
      return (await db.query(`DELETE FROM ${table} WHERE ${id} = $1`, [key])).rowCount;
    }
  };
};
