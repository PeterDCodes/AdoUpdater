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
let key = '', page = 'overview', data, days = 30, generation = 0;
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
  generation++;
  $('nav').replaceChildren();
  for (const [path, spec] of Object.entries({ overview: {}, ...pages })) {
    const tab = element('button', spec.name ? spec.name + 's' : 'Overview');
    if (path === page) tab.className = 'selected';
    tab.onclick = () => { page = path; render(); };
    $('nav').append(tab);
  }
  $('#overview')?.remove();
  $('#records').hidden = page === 'overview';
  if (page === 'overview') {
    $('#title').textContent = 'Overview';
    $('#add').hidden = true;
    showOverview(generation);
    return;
  }
  const { name, id, fields } = pages[page];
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
  generation++;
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

function panel(parent, title) {
  const section = element('section', '');
  section.append(element('h2', title));
  parent.append(section);
  return section;
}

function chart(parent, title, points, keys) {
  const section = panel(parent, title);
  const max = Math.max(1, ...points.map(p => keys.reduce((n, key) => n + p[key], 0)));
  const plot = element('div', '');
  plot.className = 'plot';
  for (const point of points) {
    const column = element('div', '');
    column.title = [point.date, ...keys.map(k => k + ': ' + point[k])].join(' · ');
    column.setAttribute('aria-label', column.title);
    column.setAttribute('role', 'img');
    for (const key of keys) {
      const bar = element('div', '');
      bar.className = key;
      bar.style.height = (100 * point[key] / max) + '%';
      column.append(bar);
    }
    plot.append(column);
  }
  section.append(plot, element('span', points[0].date + ' – ' + points.at(-1).date + ' UTC'));
}

async function showOverview(current) {
  const root = element('div', '');
  root.id = 'overview';
  $('#workspace').append(root);
  const controls = element('div', '');
  controls.className = 'controls';
  const range = element('select', '');
  range.setAttribute('aria-label', 'Activity period');
  for (const n of [7, 30, 90]) range.add(new Option('Last ' + n + ' days', n, false, n === days));
  range.onchange = () => { days = Number(range.value); render(); };
  const reload = element('button', 'Refresh');
  reload.onclick = render;
  const message = element('span', 'Loading overview…');
  message.setAttribute('role', 'status');
  controls.append(range, reload, message);
  root.append(controls);
  let result;
  try {
    result = await api('overview?days=' + days);
  } catch (error) {
    message.textContent = error.message;
    return;
  }
  if (current !== generation) return;
  const { now, daily, projects, requests, failed, active, ready, attention } = result;
  message.textContent = 'Updated ' + new Date(now * 1000).toLocaleString();
  const cards = element('div', '');
  cards.className = 'metrics';
  root.append(cards);
  for (const [label, value] of [
    ['Projects', projects.length], ['Deployment ready', ready], ['Active releases', active],
    ['Update requests', requests], ['Success rate', requests ?
      (100 * (requests - failed) / requests).toFixed(1) + '%' : '—'], ['Needs attention', attention]
  ]) panel(cards, label).append(element('strong', value));
  root.append(element('p', 'Success means a download link was issued. Readiness checks release and credential settings.'));
  const charts = element('div', '');
  charts.className = 'charts';
  root.append(charts);
  chart(charts, 'Update requests', daily, ['success', 'failed']);
  charts.firstChild.append(element('p', (requests - failed) + ' links issued (blue) · ' + failed + ' failed (red)'));
  chart(charts, 'Releases published', daily, ['releases']);
  const ranking = panel(charts, 'Requests by project');
  const sorted = [...projects].sort((a, b) => b.requests - a.requests);
  for (const p of sorted.filter(p => p.requests)) {
    const bar = element('progress', '');
    bar.max = sorted[0].requests;
    bar.value = p.requests;
    ranking.append(element('div', p.name + ' · ' + p.requests), bar);
  }
  if (!sorted[0]?.requests) ranking.append('No project activity yet.');

  const alerts = panel(root, 'Needs attention');
  if (!attention && !failed) alerts.append('No issues detected.');
  if (failed) alerts.append(element('p', failed + ' failed requests in this period, including unknown projects.'));
  const status = panel(root, 'Deployment status');
  for (const path of ['projects', 'releases', 'credentials']) {
    const button = element('button', 'Manage ' + path);
    button.onclick = () => { page = path; render(); };
    status.append(button);
  }
  if (!projects.length) {
    status.append(element('p', 'Create a project to see deployment status.'));
    return;
  }
  const table = element('table', '');
  const header = table.createTHead().insertRow();
  for (const label of ['Project', 'Version', 'Build', 'Published (local)', 'Credential', 'Status']) {
    header.append(element('th', label));
  }
  const body = table.createTBody();
  for (const p of projects) {
    const issues = [];
    if (!p.active) issues.push('No active release');
    if (p.credential !== 'Valid') issues.push('Credential: ' + p.credential);
    if (p.failed) issues.push(p.failed + ' failed requests');
    if (issues.length) alerts.append(element('p', p.name + ' — ' + issues.join(' · ')));
    const row = body.insertRow();
    for (const value of [p.name, p.version, p.build, p.active ?
      new Date(p.published * 1000).toLocaleString() : null, p.credential, p.ready ? 'Ready' : 'Blocked']) {
      row.insertCell().textContent = value ?? '—';
    }
    row.lastChild.className = p.ready ? 'ready' : 'danger';
  }
  status.append(table);
}
