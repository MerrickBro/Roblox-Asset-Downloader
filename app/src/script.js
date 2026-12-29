'use strict';

const get = id => document.getElementById(id);
const api = window.downloader;
const form = get('form');
const fields = {
  single: { asset: get('assetId'), place: get('placeId') },
  bulk: { asset: get('assetIds'), place: get('placeIds') }
};
const cookie = get('cookie');
const remember = get('remember');
const saveState = get('saveState');
const result = get('result');
const progress = result.querySelector('progress');
const download = get('download');
const confirmClear = get('confirm');
let tab, secrets, issue, timer;
let dirty = false, busy = false, libraryState;

function status(message, error = '') {
  saveState.classList.toggle('error', !!error);
  saveState.classList.toggle('saving', dirty && !error);
  saveState.textContent = error ? 'Not saved' : message;
  get('saveError').textContent = error;
  get('saveError').hidden = !error;
}

function values(mode, forDisk = false) {
  const { remember, cookie, useStored } = secrets[mode];
  return {
    asset: fields[mode].asset.value, place: fields[mode].place.value,
    remember, useStored, cookie: forDisk && !remember ? '' : cookie
  };
}

function flush() {
  clearTimeout(timer);
  if (!dirty || issue) return;
  let error;
  try { error = api.save({ tab, single: values('single', true), bulk: values('bulk', true) }); }
  catch { error = null; }
  if (error === '') {
    dirty = false;
    status('Saved locally');
  } else {
    status('', error || 'Changes could not be saved. Please try again.');
  }
}

function changed(immediate = false) {
  result.hidden = true;
  if (issue) return;
  dirty = true;
  clearTimeout(timer);
  if (immediate) flush();
  else {
    status('Saving…');
    timer = setTimeout(flush, 220);
  }
}

function updateSecret() {
  const entry = secrets[tab];
  cookie.placeholder = entry.useStored ? '••••••••   Saved on this PC' : 'For private assets only';
  cookie.classList.toggle('stored', entry.useStored);
  cookie.nextElementSibling.hidden = !(entry.useStored || entry.cookie);
  get('protection').hidden = !entry.remember;
}

function updateAction() {
  if (busy) return;
  const bulk = tab === 'bulk';
  let label = 'Download asset';
  if (bulk) {
    const { ids } = assetIds.parse(fields.bulk.asset.value, 'asset', true);
    const places = assetIds.parse(fields.bulk.place.value, 'place', true).ids;
    get('count').textContent = fields.bulk.asset.value.trim() ? ids.length + ' found' : '';
    get('placeCount').textContent = fields.bulk.place.value.trim() ? places.length + ' found' : 'Optional';
    label = !ids.length ? 'Download assets' : 'Download ' + ids.length + (ids.length === 1 ? ' asset' : ' assets');
  }
  download.textContent = label;
  download.title = bulk ? (libraryState?.keys.download || 'Ctrl+Enter') : 'Enter';
  get('ready').querySelector('.shortcut').textContent = download.title + ' to download';
}

function selectTab(mode) {
  tab = mode;
  for (const name of ['single', 'bulk']) {
    get(name).setAttribute('aria-pressed', name === tab);
    get(name + 'Fields').hidden = name !== tab;
  }
  cookie.value = secrets[tab].cookie;
  remember.checked = secrets[tab].remember;
  updateSecret();
  updateAction();
}

function hydrate(data) {
  clearTimeout(timer);
  dirty = false;
  issue = data.issue;
  remember.disabled = !!issue;
  secrets = {};
  for (const mode of ['single', 'bulk']) {
    const entry = data[mode];
    secrets[mode] = { remember: entry.remember, useStored: entry.useStored, cookie: '' };
    for (const [name, field] of Object.entries(fields[mode])) {
      field.value = entry[name];
      field.nextElementSibling.hidden = !field.value;
      field.removeAttribute('aria-invalid');
    }
  }
  result.hidden = true;
  selectTab(data.tab);
  status(data.saved ? 'Saved locally' : 'Autosave on', issue);
}

for (const mode of ['single', 'bulk']) {
  get(mode).addEventListener('click', () => {
    if (busy || tab === mode) return;
    selectTab(mode);
    changed(true);
  });
  for (const field of Object.values(fields[mode])) {
    field.addEventListener('input', () => {
      field.removeAttribute('aria-invalid');
      field.nextElementSibling.hidden = !field.value;
      updateAction();
      changed();
    });
  }
}

cookie.addEventListener('input', () => {
  const entry = secrets[tab];
  entry.cookie = cookie.value;
  entry.useStored = false;
  updateSecret();
  result.hidden = true;
  if (entry.remember) changed(!cookie.value);
});

remember.addEventListener('change', () => {
  const entry = secrets[tab];
  entry.remember = remember.checked;
  if (!entry.remember) entry.useStored = false;
  updateSecret();
  changed(true);
});

for (const button of document.querySelectorAll('.erase')) {
  button.addEventListener('click', () => {
    const field = button.previousElementSibling;
    field.value = '';
    field.dispatchEvent(new Event('input'));
    flush();
    field.focus();
  });
}

get('clearAll').addEventListener('click', () => {
  confirmClear.returnValue = '';
  confirmClear.showModal();
});

get('remove').addEventListener('click', event => {
  event.preventDefault();
  confirmClear.close();
  clearTimeout(timer);
  const cleared = api.clear();
  if (cleared?.ok) {
    hydrate(cleared.state);
    if (!issue) status('Entries cleared');
    fields.single.asset.focus();
  } else status('', cleared?.issue || 'Could not clear the saved entries.');
});

function message(type, text) {
  result.className = type;
  result.querySelector('span').textContent = text;
  result.hidden = false;
  progress.hidden = type !== 'active';
}

get('openFolder').addEventListener('click', async () => {
  if (!await api.openFolder().catch(() => false)) message('error', 'Could not open the download folder.');
});

function setBusy(value) {
  busy = value;
  get('version').disabled = value;
  get('retry').disabled = get('forgetRetry').disabled = value;
  for (const control of document.querySelectorAll('.tabs button, .box input, textarea, .erase, #clearAll')) {
    control.disabled = value;
  }
  remember.disabled = value || !!issue;
  download.classList.toggle('stopping', value);
  download.type = value ? 'button' : 'submit';
  download.disabled = false;
  if (value) {
    download.textContent = 'Stop download';
    download.title = 'Stop';
    progress.removeAttribute('value');
    message('active', 'Starting download…');
  } else {updateAction(); api.update('view').then(showUpdates);}
}

function finish(outcome) {
  if (outcome.unsaved) return message('error','Downloaded files were kept, but history could not be saved.');
  if (outcome.error) return message('error', outcome.error);
  const { saved, total, failed, problem, lastName, cancelled, stopped, list } = outcome;
  if (cancelled) return message('info', 'Stopped. Saved ' + saved + ' of ' + total + ' files.');
  if (!failed) {
    return message('success', total === 1 ? 'Saved ' + lastName + '.' : 'Saved ' + saved + ' files.');
  }
  if (total === 1) return message('error', problem);
  const summary = saved + ' saved, ' + failed + ' failed' + (stopped ? ', ' + (total - failed - saved) + ' skipped' : '') + '. ';
  const detail = list ? ' See ' + list + ' in the download folder.' : ' Could not save the list of failed IDs.';
  message('error', summary + problem + detail);
}

api.onProgress(({ current, total, id }) => {
  if (!busy || download.disabled) return;
  progress.max = total;
  if (total > 1) progress.value = current - 1;
  message('active', 'Downloading ' + current + ' of ' + total + '   ·   ' + id);
});

download.addEventListener('click', event => {
  if (!busy) return;
  event.preventDefault();
  download.disabled = true;
  download.textContent = 'Stopping…';
  api.stop();
});

form.addEventListener('submit', async event => {
  event.preventDefault();
  if (busy) return;
  flush();
  for (const [name, field] of Object.entries(fields[tab])) {
    const parsed = assetIds.parse(field.value, name, tab === 'bulk');
    if (parsed.error) {
      field.setAttribute('aria-invalid', 'true');
      field.focus();
      return message('error', parsed.error);
    }
  }
  await startDownload({tab,...values(tab)});
});

async function startDownload(request) {
  if (busy) return;
  setBusy(true);
  try { finish(await api.start(request)); }
  catch { message('error', 'Could not start the download. Check the entries and try again.'); }
  finally { setBusy(false); await loadLibrary(); }
}
window.addEventListener('beforeunload', flush);
window.addEventListener('blur', flush);
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
hydrate(api.read());

const about = get('about');
const updateButton = get('checkUpdate');
let releaseAction = 'check';
function showUpdates({ version, mode, state, tag }) {
  const hint = state === 'ready' || state === 'downloading'
    ? 'View update status' : 'Check for updates and download a newer installer';
  for (const button of [get('version'), get('build')]) {
    button.textContent = 'v' + version;
    button.title = hint;
    button.setAttribute('aria-label', 'Version ' + version + '. ' + hint);
  }
  for (const element of about.querySelectorAll('[data-mode]')) {
    element.setAttribute('aria-pressed', String(element.dataset.mode === mode));
    element.disabled = state === 'downloading' || state === 'checking';
  }
  get('updateHint').textContent = {
    auto: 'Check every three hours. Install verified updates when the app closes.',
    notify: 'Check every three hours. Click the version to download an update.',
    off: 'Automatic checks are off. Click the version to fetch an update.'
  }[mode];
  const waiting = state === 'ready' || state === 'found';
  get('aboutButton').textContent = waiting ? 'Update' : 'About';
  get('aboutButton').classList.toggle('prompt', waiting);
  get('updateState').textContent = {
    idle: 'GitHub Releases', checking: 'Checking…', latest: 'Up to date',
    found: tag + ' available', downloading: 'Downloading ' + tag + '…',
    ready: tag + (mode === 'auto' ? ' installs on exit' : ' ready'),
    failed: 'Update failed. Try again.', unsaved: 'Could not save update mode.'
  }[state];
  releaseAction = waiting ? 'install' : 'check';
  updateButton.disabled = state === 'checking' || state === 'downloading' || (waiting && busy);
  updateButton.textContent = waiting ? (busy ? 'Download active' : 'Install now') : 'Check now';
}
function openUpdates(action) {
  flush();
  if (!about.open) about.showModal();
  about.scrollTop = 0;
  api.update(action).then(showUpdates);
}
get('aboutButton').addEventListener('click', () => openUpdates('view'));
for (const button of [get('version'), get('build')])
  button.addEventListener('click', () => openUpdates('fetch'));
get('aboutClose').addEventListener('click', () => about.close());
for (const button of about.querySelectorAll('[data-link]'))
  button.addEventListener('click', () => api.link(button.dataset.link));
for (const button of about.querySelectorAll('[data-mode]'))
  button.addEventListener('click', () => api.update('mode',button.dataset.mode).then(showUpdates));
updateButton.addEventListener('click', () => {
  flush();
  api.update(releaseAction).then(showUpdates);
});
api.onUpdate(showUpdates);
api.update('view').then(showUpdates);
