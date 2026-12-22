const { latestRelease } = require('./data');

async function signedUrl(release, token, diagnostic) {
  const org = encodeURIComponent(release.ado_organization);
  const project = encodeURIComponent(release.ado_project);
  const base = `https://dev.azure.com/${org}/${project}/_apis`;
  const options = {
    headers: { Authorization: 'Basic ' + Buffer.from(':' + token).toString('base64') },
    signal: AbortSignal.timeout(10000),
    redirect: 'manual'
  };

  async function get(stage, path) {
    diagnostic.stage = stage;
    diagnostic.status = undefined;
    diagnostic.reason = 'request failed';
    const response = await fetch(base + path, options);
    diagnostic.status = response.status;
    diagnostic.reason = 'unexpected HTTP status';
    if (!response.ok) {
      // Keep free-form Azure messages and request URLs out of logs.
      const failure = await response.json().catch(() => null);
      const code = failure?.message?.match?.(/\b(?:TF|VS)\d{4,9}\b/)?.[0];
      if (code) diagnostic.azureCode = code;
      if (/^[A-Za-z]{1,80}Exception$/.test(failure?.typeKey)) diagnostic.azureType = failure.typeKey;
      if (stage === 'build' && response.status === 400) {
        diagnostic.organizationHasPath = org.includes('%2F');
        diagnostic.projectHasPath = project.includes('%2F');
        diagnostic.projectAlreadyEncoded = /%25[0-9a-f]{2}/i.test(project);
      }
      throw new Error('Azure request failed');
    }
    diagnostic.reason = 'invalid JSON';
    const data = await response.json();
    diagnostic.reason = stage === 'build' ? 'missing pipeline ID' : 'missing or invalid signed URL';
    return data;
  }

  const id = release.ado_build_id;
  const build = await get('build', `/build/builds/${id}?api-version=7.1`);
  const pipeline = build.definition.id;
  if (!Number.isSafeInteger(pipeline)) throw new Error('Missing pipeline ID');

  const name = encodeURIComponent(release.artifact_name);
  const artifact = await get(
    'artifact',
    `/pipelines/${pipeline}/runs/${id}/artifacts?artifactName=${name}&$expand=signedContent&api-version=7.1`
  );
  const url = artifact.signedContent.url;
  if (new URL(url).protocol !== 'https:') throw new Error('Invalid artifact URL');
  return url;
}

exports.getRelease = async function (value, event = {}) {
  if (typeof value !== 'string' || !value.trim() || value.includes('\0')) {
    return { status: 400, body: { error: 'name must be a non-empty project name' } };
  }

  const release = await latestRelease(value);
  if (!release) return { status: 404, body: { error: 'No active release' } };

  event.project = release.cd_project;
  event.release = release.cd_release;
  let token;
  try {
    if (release.token_ciphertext) token = require('./tokens').decrypt(release);
  } catch {
    console.warn('Credential authentication failed for project', release.cd_project);
  }
  if (!token) return { status: 503, body: { error: 'Azure credential unavailable' } };

  const { cd_project } = release;
  const diagnostic = { cd_project, build: release.ado_build_id };
  try {
    const url = await signedUrl(release, token, diagnostic);
    return { status: 200, body: { cd_project, version: release.version, url } };
  } catch (error) {
    if (error.name === 'TimeoutError') diagnostic.reason = 'timeout';
    if (/^[A-Z_0-9]{2,48}$/.test(error.cause?.code)) diagnostic.code = error.cause.code;
    console.warn('Azure release lookup failed', diagnostic);
    return { status: 502, body: { error: 'Could not retrieve signed Azure artifact URL' } };
  }
};
