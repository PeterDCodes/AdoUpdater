const { db } = require('./data');

exports.record = async function ({ project, release, status = 500 }, name) {
  try {
    await db.query(`
      INSERT INTO update_request (cd_project, cd_release, status)
      VALUES (COALESCE($1, (SELECT cd_project FROM projects WHERE ds_project_name = $4)), $2, $3)
    `, [project, release, status, status === 404 ? name : null]);
  } catch (error) {
    console.warn('Request metrics unavailable', error.code);
  }
};

exports.cleanup = async function () {
  try {
    await db.query("DELETE FROM update_request WHERE requested_at < now() - interval '90 days'");
  } catch (error) {
    console.warn('Metrics cleanup failed', error.code);
  }
};

const day = 86400;

exports.overview = async function (days, configured) {
  const now = Math.floor(Date.now() / 1000);
  const start = (Math.floor(now / day) - days + 1) * day;
  const { rows } = await db.query(`
    SELECT p.cd_project, p.ds_project_name AS name, r.version, r.ado_build_id AS build,
           r.published_at::float8 AS published, r.active, c.secret_ref, c.expires_at::float8 AS expiry
    FROM projects p
    LEFT JOIN LATERAL (
      SELECT *, count(*) OVER ()::int AS active FROM ota_release
      WHERE cd_project = p.cd_project AND is_active = 1
      ORDER BY published_at DESC, cd_release DESC LIMIT 1
    ) r ON true
    LEFT JOIN credential c ON c.cd_project = p.cd_project AND c.is_active = 1
    ORDER BY p.ds_project_name`);
  const activity = await db.query(`
    SELECT cd_project, floor(extract(epoch FROM requested_at) / 86400)::int AS bucket,
           count(*) FILTER (WHERE status = 200)::int AS success,
           count(*) FILTER (WHERE status <> 200)::int AS failed
    FROM update_request WHERE requested_at >= to_timestamp($1)
    GROUP BY cd_project, bucket`, [start]);
  const publications = await db.query(`
    SELECT (published_at / 86400)::int AS bucket, count(*)::int AS releases
    FROM ota_release WHERE published_at BETWEEN $1 AND $2 GROUP BY bucket`, [start, now]);

  const daily = Array.from({ length: days }, (_, i) => ({
    date: new Date((start + i * day) * 1000).toISOString().slice(0, 10),
    success: 0, failed: 0, releases: 0
  }));
  const projects = rows.map(({ secret_ref, expiry, ...row }) => {
    const credential = !secret_ref ? 'Missing' : expiry <= now ? 'Expired'
      : !configured(secret_ref) ? 'Unconfigured' : expiry <= now + 30 * day ? 'Expiring soon' : 'Valid';
    const ready = !!row.active && ['Valid', 'Expiring soon'].includes(credential);
    return { ...row, credential, ready, requests: 0, failed: 0 };
  });
  const byId = new Map(projects.map(p => [p.cd_project, p]));
  let requests = 0, failed = 0;
  for (const row of activity.rows) {
    const point = daily[row.bucket - start / day];
    if (!point) continue;
    point.success += row.success;
    point.failed += row.failed;
    requests += row.success + row.failed;
    failed += row.failed;
    const project = byId.get(row.cd_project);
    if (project) {
      project.requests += row.success + row.failed;
      project.failed += row.failed;
    }
  }
  for (const row of publications.rows) daily[row.bucket - start / day].releases = row.releases;
  return { now, daily, projects, requests, failed,
    ready: projects.filter(p => p.ready).length,
    active: projects.reduce((sum, p) => sum + (p.active || 0), 0),
    attention: projects.filter(p => !p.ready || p.credential !== 'Valid').length };
};
