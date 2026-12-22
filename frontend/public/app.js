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
    fields: { cd_project: 'Project', token: 'Personal access token', expires_at: 'Expires (local)', is_active: 'Active' }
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
  if (!window.isSecureContext) {
    $('#error').textContent = 'Use HTTPS or localhost to sign in.';
    return;
  }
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

function timeLeft(seconds) {
  if (seconds <= 0) return 'Expired';
  const minutes = Math.floor(seconds / 60);
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return Math.floor(hours / 24) + 'd ' + hours % 24 + 'h';
  if (hours) return hours + 'h ' + minutes % 60 + 'm';
  return minutes ? minutes + 'm' : '<1m';
}

let credentialTimer;
function render() {
  clearInterval(credentialTimer);
  generation++;
  $('nav').replaceChildren();
  for (const [path, spec] of Object.entries({ overview: {}, ...pages })) {
    const tab = element('button', spec.name ? spec.name + 's' : 'Overview');
    if (path === page) tab.className = 'selected';
    tab.onclick = () => { page = path; render(); };
    $('nav').append(tab);
  }
  $('#overview')?.remove();
  $('.controls')?.remove();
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
  const updates = [];
  if (page === 'credentials') {
    delete columns.is_active;
    columns.time_left = 'Time left';
    columns.is_active = fields.is_active;
    delete columns.token;
  }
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
      else if (field === 'time_left') {
        updates.push(now => { cell.textContent = timeLeft(item.expires_at - now); });
      } else if (field === 'is_active') {
        const badge = element('span', value ? 'Active' : 'Inactive');
        if (value) badge.className = 'active';
        cell.append(badge);
        if (value && page === 'credentials') {
          updates.push(now => {
            const expired = item.expires_at <= now;
            badge.textContent = expired ? 'Expired' : 'Active';
            badge.className = expired ? '' : 'active';
          });
        }
      } else cell.textContent = value;
    }
    const change = element('button', 'Edit');
    change.onclick = () => edit(item);
    const remove = element('button', 'Delete');
    remove.className = 'danger';
    remove.onclick = async () => {
      if (!confirm('Delete ' + (item.ds_project_name || item.version || 'credential #' + item.cd_credential) + '?')) return;
      try {
        await api(page + '/' + item[id], 'DELETE');
        await refresh();
      } catch (error) { $('#error').textContent = error.message; }
    };
    row.insertCell().append(change, remove);
  }
  if (updates.length) {
    const tick = () => {
      const now = Date.now() / 1000;
      for (const update of updates) update(now);
    };
    tick();
    credentialTimer = setInterval(tick, 10000);
  }
  records.append(table);
}

function edit(item = {}) {
  const { name, id, fields } = pages[page];
  generation++;
  const defaults = { artifact_name: 'dist', published_at: Math.floor(Date.now() / 1000) };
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
    if (field === 'token') {
      input.type = 'password';
      input.autocomplete = 'new-password';
      input.required = !item[id];
      input.value = '';
      if (item[id]) input.placeholder = 'Leave blank to keep current token';
      dialog.onclose = () => { input.value = ''; };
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
  plot.dataset.max = max.toLocaleString();
  plot.style.setProperty('--scale-width', (plot.dataset.max.length + 2) + 'ch');
  for (const point of points) {
    const column = element('div', '');
    column.title = [point.date, ...keys.map(k => k + ': ' + point[k])].join(' · ');
    column.setAttribute('aria-label', column.title);
    column.setAttribute('role', 'img');
    for (const key of keys) {
      const bar = element('div', '');
      if (!point[key]) continue;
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
  reload.onclick = refresh;
  const message = element('span', 'Loading overview…');
  message.setAttribute('role', 'status');
  controls.append(range, reload, message);
  $('.row').append(controls);
  let result;
  try {
    result = await api('overview?days=' + days);
  } catch (error) {
    message.textContent = error.message;
    return;
  }
  if (current !== generation) return;
  const { now, daily, projects, requests, failed, active, ready } = result;
  message.textContent = 'Updated ' + new Date(now * 1000).toLocaleString();
  const cards = element('div', '');
  cards.className = 'metrics';
  root.append(cards);
  const expired = data.credentials.filter(item => item.expires_at <= now).length;
  for (const [label, value, detail] of [
    ['Projects', projects.length], ['Deployment ready', ready], ['Active releases', active],
    ['Credentials', data.credentials.length, expired + ' expired'],
    ['Update requests', requests], ['Success rate', requests ?
      (100 * (requests - failed) / requests).toFixed(1) + '%' : '—']
  ]) {
    const card = panel(cards, label);
    card.append(element('strong', value));
    if (detail) card.append(element('span', detail));
  }
  root.append(element('p', 'Success means a download link was issued. Readiness checks release and credential settings.'));
  const charts = element('div', '');
  charts.className = 'charts';
  root.append(charts);
  chart(charts, 'Update requests', daily, ['success', 'failed']);
  charts.firstChild.append(element('p', (requests - failed) + ' links issued (blue) · ' + failed + ' failed (red)'));
  chart(charts, 'Releases published', daily, ['releases']);
  const ranking = panel(charts, 'Requests by project');
  ranking.className = 'ranking';
  const sorted = [...projects].sort((a, b) => b.requests - a.requests);
  for (const p of sorted.filter(p => p.requests)) {
    const bar = element('progress', '');
    bar.setAttribute('aria-label', p.name + ' · ' + p.requests);
    bar.max = sorted[0].requests;
    bar.value = p.requests;
    ranking.append(element('div', p.name + ' · ' + p.requests), bar);
  }
  if (!sorted[0]?.requests) ranking.append('No project activity yet.');
}
