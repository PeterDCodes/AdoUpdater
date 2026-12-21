const $ = selector => document.querySelector(selector);
function element(tag, text) {
  const node = document.createElement(tag);
  node.textContent = text;
  return node;
}

const pages = {
  projects: {
    name: 'Project', id: 'cd_project',
    fields: { ds_project_name: 'Project name', ado_organization: 'Azure organization', ado_project: 'Azure project' }
  },
  releases: {
    name: 'Release', id: 'cd_release',
    fields: { cd_project: 'Project', version: 'Version', ado_build_id: 'Build ID',
      artifact_name: 'Artifact', published_at: 'Published (local)', is_active: 'Active' }
  },
  credentials: {
    name: 'Credential', id: 'cd_credential',
    fields: { cd_project: 'Project', secret_ref: 'Token variable', expires_at: 'Expires (local)', is_active: 'Active' }
  }
};
let key = '', page = 'projects', data;
const dialog = $('dialog');
const dates = ['published_at', 'expires_at'];

async function api(path, method = 'GET', values) {
  const response = await fetch('/api/' + path, {
    method, headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
    body: JSON.stringify(values)
  });
  if (response.status === 204) return;
  const result = await response.json().catch(() => null);
  if (!response.ok || !result) throw Error(result?.error || 'Backend unavailable.');
  return result;
}

async function refresh() {
  $('#error').textContent = '';
  try {
    const paths = Object.keys(pages);
    const results = await Promise.all(paths.map(path => api(path)));
    data = Object.fromEntries(paths.map((path, i) => [path, results[i]]));
    $('#login').hidden = true;
    $('#workspace').hidden = $('#logout').hidden = false;
    render();
  } catch (error) {
    $('#error').textContent = error.message;
  }
}

$('#login').onsubmit = event => {
  event.preventDefault();
  key = $('#key').value.trim();
  $('#key').value = '';
  refresh();
};
$('#logout').onclick = () => location.reload();
$('#cancel').onclick = () => dialog.close();
$('#add').onclick = () => edit();

function projectName(project) {
  return project.ds_project_name + ' (#' + project.cd_project + ')';
}

function render() {
  const { name, id, fields } = pages[page];
  $('nav').replaceChildren();
  for (const [path, spec] of Object.entries(pages)) {
    const tab = element('button', spec.name + 's');
    if (path === page) tab.className = 'selected';
    tab.onclick = () => { page = path; render(); };
    $('nav').append(tab);
  }
  $('#title').textContent = name + 's';
  const needsProject = page !== 'projects' && !data.projects.length;
  $('#add').hidden = needsProject;
  $('#add').textContent = '+ Add ' + name.toLowerCase();
  const records = $('#records');
  records.replaceChildren();
  if (!data[page].length) {
    records.append(element('p', needsProject ? 'Create a project first.' : 'No ' + page + ' yet.'));
    return;
  }
  const table = element('table', '');
  const heading = table.createTHead().insertRow();
  const columns = { ...fields };
  if (page === 'projects') columns.cd_project = 'ID';
  if (page === 'credentials') columns.configured = 'Token';
  for (const label of [...Object.values(columns), 'Actions']) heading.append(element('th', label));
  const body = table.createTBody();
  for (const item of data[page]) {
    const row = body.insertRow();
    for (const field of Object.keys(columns)) {
      const cell = row.insertCell();
      const value = item[field];
      if (field === 'cd_project' && page !== 'projects') {
        const project = data.projects.find(p => p.cd_project === value);
        cell.textContent = project ? projectName(project) : value;
      } else if (dates.includes(field)) cell.textContent = new Date(value * 1000).toLocaleString();
      else if (field === 'configured') cell.textContent = value ? 'Configured' : 'Missing';
      else if (field === 'is_active') {
        const expired = item.expires_at <= Date.now() / 1000;
        const badge = element('span', !value ? 'Inactive' : expired ? 'Expired' : 'Active');
        if (value && !expired) badge.className = 'active';
        cell.append(badge);
      } else cell.textContent = value;
    }
    const change = element('button', 'Edit');
    change.onclick = () => edit(item);
    const remove = element('button', 'Delete');
    remove.className = 'danger';
    remove.onclick = async () => {
      if (!confirm('Delete ' + (item.ds_project_name || item.version || item.secret_ref) + '?')) return;
      try {
        await api(page + '/' + item[id], 'DELETE');
        await refresh();
      } catch (error) { $('#error').textContent = error.message; }
    };
    row.insertCell().append(change, remove);
  }
  records.append(table);
}

function edit(item = {}) {
  const { name, id, fields } = pages[page];
  const defaults = { artifact_name: 'dist', published_at: Math.floor(Date.now() / 1000), secret_ref: 'ADO_PAT' };
  $('h2').textContent = (item[id] ? 'Edit ' : 'Add ') + name.toLowerCase();
  $('#warning').textContent = '';
  $('#fields').replaceChildren();
  const controls = {};
  for (const [field, caption] of Object.entries(fields)) {
    const value = item[field] ?? defaults[field] ?? '';
    const label = element('label', caption);
    const input = document.createElement(field === 'cd_project' ? 'select' : 'input');
    controls[field] = input;
    input.required = field !== 'is_active';
    if (field === 'cd_project') {
      for (const p of data.projects) input.add(new Option(projectName(p), p.cd_project));
      if (value) input.value = value;
    } else if (field === 'is_active') {
      input.type = 'checkbox';
      input.checked = Boolean(value);
    } else if (dates.includes(field)) {
      input.type = 'datetime-local';
      input.step = '1';
      if (value) {
        const date = new Date(value * 1000);
        input.value = new Date(date - date.getTimezoneOffset() * 60000).toISOString().slice(0, 19);
      }
    } else {
      if (field === 'ado_build_id') { input.type = 'number'; input.min = '1'; }
      input.maxLength = 255;
      input.value = value;
    }
    if (field === 'is_active') label.prepend(input);
    else label.append(input);
    $('#fields').append(label);
    if (field === 'secret_ref') {
      input.pattern = 'ADO_PAT(_[A-Z0-9_]+)?';
      $('#fields').append(element('p', 'Enter the backend variable name, e.g. ADO_PAT_MOBILE. Never paste a token here.'));
    }
  }
  $('#editor').onsubmit = async event => {
    event.preventDefault();
    const values = {};
    for (const [field, input] of Object.entries(controls)) {
      if (dates.includes(field)) values[field] = Date.parse(input.value) / 1000;
      else if (field === 'is_active') values[field] = Number(input.checked);
      else if (['ado_build_id', 'cd_project'].includes(field)) values[field] = Number(input.value);
      else values[field] = input.value.trim();
    }
    $('#save').disabled = true;
    try {
      if (item[id]) await api(page + '/' + item[id], 'PUT', values);
      else await api(page, 'POST', values);
      dialog.close();
      await refresh();
    } catch (error) { $('#warning').textContent = error.message; }
    finally { $('#save').disabled = false; }
  };
  dialog.showModal();
}
