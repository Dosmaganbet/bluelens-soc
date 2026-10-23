'use strict';

// All log content is inserted as text nodes. Never interpret a log as HTML.
const $ = (selector, root = document) => root.querySelector(selector);
const h = (tag, props = {}, ...children) => {
  const el = document.createElement(tag);
  Object.entries(props).forEach(([key, value]) => {
    if (value === undefined || value === null || key === 'value') return;
    if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
    else if (key === 'className') el.className = value;
    else if (key === 'style') Object.assign(el.style, value);
    else if (['checked', 'disabled', 'hidden', 'open', 'required', 'selected'].includes(key)) el[key] = Boolean(value);
    else el.setAttribute(key, String(value));
  });
  children.flat(Infinity).forEach(child => {
    if (child !== undefined && child !== null && child !== false) el.append(child instanceof Node ? child : document.createTextNode(String(child)));
  });
  if (Object.hasOwn(props, 'value')) el.value = props.value;
  return el;
};
const shapes = {
  overview: ['M3 3h7v7H3z', 'M14 3h7v7h-7z', 'M3 14h7v7H3z', 'M14 14h7v7h-7z'],
  events: ['M4 4h16v16H4z', 'M4 9h16', 'M9 9v11', 'M12 13h5', 'M12 16h5'],
  settings: ['M4 6h16', 'M4 12h16', 'M4 18h16', 'M8 3v6', 'M16 9v6', 'M10 15v6'],
  guide: ['M12 5c-3-2-6-2-9-1v15c3-1 6-1 9 1 3-2 6-2 9-1V4c-3-1-6-1-9 1z', 'M12 5v15'],
  upload: ['M12 16V3', 'M7 8l5-5 5 5', 'M4 15v6h16v-6'],
  download: ['M12 3v13', 'M7 11l5 5 5-5', 'M4 16v5h16v-5'],
  database: ['M4 5c0-4 16-4 16 0s-16 4-16 0z', 'M4 5v14c0 4 16 4 16 0V5', 'M4 12c0 4 16 4 16 0'],
  shield: ['M12 3l8 3v6c0 5-8 9-8 9s-8-4-8-9V6z', 'M9 12l2 2 4-5'],
  warning: ['M12 3l10 18H2z', 'M12 9v5', 'M12 17v.2'],
  users: ['M9 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8', 'M2 21v-3c0-5 14-5 14 0v3', 'M16 5c5 0 5 7 0 7', 'M19 15c3 0 3 3 3 6'],
  network: ['M9 3h6v6H9z', 'M2 16h6v5H2z', 'M16 16h6v5h-6z', 'M12 9v4', 'M5 16v-3h14v3'],
  lock: ['M5 10h14v11H5z', 'M8 10V6a4 4 0 0 1 8 0v4', 'M12 14v3'],
  arrow: ['M5 12h14', 'M14 7l5 5-5 5'],
  search: ['M10 17a7 7 0 1 0 0-14 7 7 0 0 0 0 14', 'M15 15l6 6'],
  close: ['M6 6l12 12', 'M6 18L18 6'],
  clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20', 'M12 6v6l4 2'],
  check: ['M5 12l4 4L19 6'],
  file: ['M14 2H5v20h14V7z', 'M14 2v5h5', 'M8 12h8', 'M8 16h8'],
  refresh: ['M3 11a9 9 0 0 1 16-6l2 3', 'M21 2v6h-6', 'M21 13a9 9 0 0 1-16 6l-2-3', 'M3 22v-6h6'],
};
function icon(name) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  el.setAttribute('viewBox', '0 0 24 24'); el.setAttribute('class', 'icon'); el.setAttribute('aria-hidden', 'true');
  (shapes[name] || shapes.shield).forEach(d => {const path = document.createElementNS(el.namespaceURI, 'path'); path.setAttribute('d', d); el.append(path);});
  return el;
}
const button = (text, fn, type = '', symbol = '') => h('button', {className: `btn ${type}`, type: 'button', onclick: fn}, symbol && icon(symbol), text);
const shortTime = value => {const d = new Date(value); return Number.isNaN(d.valueOf()) ? String(value || '—') : d.toISOString().slice(11, 19);};
const fullTime = value => {
  // Backend timestamps are UTC ISO strings; preserve their microsecond precision.
  if (typeof value === 'string' && /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d(?:\.\d{1,6})?Z$/.test(value)) return value.replace('T', ' ').replace('Z', ' UTC');
  const d = new Date(value); return Number.isNaN(d.valueOf()) ? String(value || '—') : d.toISOString().replace('T', ' ').replace('.000Z', ' UTC').replace('Z', ' UTC');
};
const timestampKey = value => {
  const match = String(value).match(/^(\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?Z$/);
  return match ? `${match[1]}.${(match[2] || '').padEnd(6, '0')}Z` : String(value);
};
const chronological = (a, b) => timestampKey(a.timestamp).localeCompare(timestampKey(b.timestamp)) || a.line_number - b.line_number;
const count = number => Number(number || 0).toLocaleString('en-US');
const statusLabel = status => ({open: 'Open', investigating: 'Investigating', closed: 'Closed'})[status] || 'Open';
const badge = (text, type) => h('span', {className: `badge ${type}`}, text);
const defaults = {brute_force_threshold: 5, brute_force_window_seconds: 300, spray_threshold: 4, spray_window_seconds: 300, success_threshold: 3, success_window_seconds: 600};
let state = {dataset: null, events: [], alerts: [], settings: defaults, samples: [], investigations: {}};
const ui = {view: 'overview', busy: false, error: '', alertQuery: '', alertRule: '', alertStatus: '', eventQuery: '', eventResult: '', eventEvidence: '', eventPage: 0, activeAlert: null, activeEvent: null, drafts: {}, previousFocus: null};
let notificationTimer;
let drawerCleanup;

function notify(message, error = false) {
  const el = $('#notification'); el.textContent = message; el.className = `notification visible${error ? ' error' : ''}`;
  clearTimeout(notificationTimer); notificationTimer = setTimeout(() => {el.className = 'notification';}, 4500);
}
async function request(path, options = {}) {
  const response = await fetch(path, {credentials: 'same-origin', ...options});
  let data;
  try { data = await response.json(); } catch { throw new Error(`The server returned an unreadable response (${response.status}). Please retry.`); }
  if (!response.ok) throw new Error(data.error || `Request failed (${response.status}).`);
  return data;
}
function applyState(data) {
  const previous = state.dataset?.id;
  state = {...state, ...data, events: data.events || [], alerts: data.alerts || [], investigations: data.investigations || {}};
  if (previous !== state.dataset?.id) {
    ui.activeAlert = null; ui.activeEvent = null; ui.drafts = {}; ui.eventPage = 0; ui.eventEvidence = '';
    ui.eventQuery = ''; ui.eventResult = ''; ui.alertQuery = ''; ui.alertRule = ''; ui.alertStatus = '';
  }
}
async function runAction(action, successMessage) {
  if (ui.busy) return;
  ui.busy = true; ui.error = '';
  $('#main').setAttribute('aria-busy', 'true');
  document.querySelectorAll('button.btn').forEach(el => {el.disabled = true;});
  try { await action(); if (successMessage) notify(successMessage); }
  catch (error) {ui.error = error.message || 'Something went wrong. Please try again.'; notify(ui.error, true);}
  finally {ui.busy = false; $('#main').removeAttribute('aria-busy'); render();}
}
async function loadSample(id) {
  if (!id) return;
  await runAction(async () => { applyState(await request(`/api/samples/${encodeURIComponent(id)}`, {method: 'POST'})); }, 'Training dataset loaded. Detections recalculated.');
}
async function upload(file) {
  if (!file) return;
  if (file.size > 2 * 1024 * 1024) {ui.error = 'This file is larger than 2 MiB. Choose a smaller JSONL file.'; render(); notify(ui.error, true); return;}
  await runAction(async () => {applyState(await request(`/api/upload?name=${encodeURIComponent(file.name)}`, {method: 'POST', headers: {'Content-Type': 'application/octet-stream'}, body: file}));}, 'File analyzed. Review any validation errors below.');
}
$('#file-input').addEventListener('change', event => {upload(event.target.files[0]); event.target.value = '';});
function go(view) {ui.view = view; ui.error = ''; render();}
function renderNavigation() {
  $('#navigation').replaceChildren(...[
    ['overview', 'Overview', 'overview'], ['events', 'Event explorer', 'events'], ['settings', 'Detection settings', 'settings'], ['guide', 'Learning guide', 'guide'],
  ].map(([id, title, symbol]) => h('button', {type: 'button', className: `nav-item ${ui.view === id ? 'active' : ''}`, title, 'aria-label': title, 'aria-current': ui.view === id ? 'page' : null, onclick: () => go(id)}, icon(symbol), h('span', {className: 'nav-label'}, title), id === 'events' && state.events.length > 0 ? h('span', {className: 'nav-count'}, count(state.events.length)) : null)));
  $('#breadcrumb-current').textContent = ({overview: 'Overview', events: 'Event explorer', settings: 'Detection settings', guide: 'Learning guide'})[ui.view];
}
function pageHeading(title, subtitle, eyebrow = 'AUTHENTICATION INTELLIGENCE') {
  return h('div', {className: 'page-heading'}, h('div', {}, h('div', {className: 'eyebrow'}, eyebrow), h('h1', {}, title), h('p', {className: 'subtitle'}, subtitle)), h('div', {className: 'heading-actions'}, button('Training data', () => {const select = $('#sample-select'); if (select) select.focus(); else {go('overview'); $('#sample-select')?.focus();}}, '', 'database'), button('Upload JSONL', () => $('#file-input').click(), 'primary', 'upload')));
}
function datasetToolbar() {
  const sampleSelect = h('select', {id: 'sample-select', 'aria-label': 'Training dataset'}, h('option', {value: ''}, 'Choose training dataset'), state.samples.map(sample => h('option', {value: sample.id}, sample.name)));
  return h('div', {className: 'sample-toolbar'}, h('div', {className: 'dataset-symbol'}, icon('database')), h('div', {className: 'dataset-description'}, h('div', {className: 'dataset-name'}, state.dataset?.name || 'No dataset selected', h('span', {className: 'tag'}, state.dataset ? 'Active dataset' : 'Get started')), h('div', {className: 'dataset-caption'}, state.dataset ? `${count(state.events.length)} valid events · ${count(state.dataset.errors?.length || 0)} rejected lines · Stored locally` : 'Upload authentication logs or explore a reproducible training scenario.')), sampleSelect, button('Load dataset', () => {if (sampleSelect.value) loadSample(sampleSelect.value); else notify('Choose a training dataset first.');}, 'compact', 'arrow'));
}
function validationNotice() {
  const errors = state.dataset?.errors || [];
  if (!errors.length) return null;
  return h('div', {className: 'notice', role: 'status'}, h('strong', {}, `${count(errors.length)} line${errors.length === 1 ? '' : 's'} could not be imported`), h('p', {}, 'Valid events were analyzed. Rejected lines are excluded from detections.'), h('details', {}, h('summary', {}, 'Show validation errors'), h('ul', {className: 'error-list'}, errors.map(error => h('li', {}, h('strong', {}, `Line ${error.line_number}: `), error.message)))));
}
function summaryStats() {
  const failures = state.events.filter(event => event.result === 'failure').length;
  const success = state.events.length - failures;
  const open = state.alerts.filter(alert => state.investigations[alert.id]?.status !== 'closed').length;
  const ips = new Set(state.events.map(event => event.source_ip)).size;
  const stats = [
    ['Total events', state.events.length, `${count(success)} successful authentications`, 'events', ''],
    ['Failed attempts', failures, `${state.events.length ? (failures / state.events.length * 100).toFixed(1) : '0'}% of imported events`, 'lock', 'warn'],
    ['Open investigations', open, `${count(state.alerts.length)} suspicions to review`, 'shield', 'teal'],
    ['Source IP addresses', ips, `${count(new Set(state.events.map(event => event.user)).size)} unique accounts`, 'network', ''],
  ];
  return h('div', {className: 'stats-grid'}, stats.map(([title, value, foot, symbol, style]) => h('div', {className: `stat ${style}`}, h('div', {className: 'stat-top'}, title, icon(symbol)), h('div', {className: 'stat-value'}, count(value)), h('div', {className: 'stat-foot'}, foot))));
}
function activityTimeline() {
  const events = state.events.map(event => ({...event, time: Date.parse(event.timestamp)})).filter(event => Number.isFinite(event.time));
  const min = events.length ? Math.min(...events.map(event => event.time)) : 0;
  const max = events.length ? Math.max(...events.map(event => event.time)) : 0;
  const bins = Array.from({length: 12}, () => ({success: 0, failure: 0}));
  const span = Math.max(max - min + 1, 1000);
  events.forEach(event => {const index = Math.min(11, Math.floor((event.time - min) / span * 12)); bins[index][event.result === 'failure' ? 'failure' : 'success'] += 1;});
  const highest = Math.max(1, ...bins.map(bin => bin.success + bin.failure));
  const barHeight = value => `${value / highest * 100}%`;
  const plot = h('div', {className: 'chart', role: 'img', 'aria-label': events.length ? `Authentication activity: ${count(events.length)} events from ${fullTime(min)} to ${fullTime(max)}. Teal indicates success; amber indicates failure.` : 'No authentication events to display.'}, h('div', {className: 'chart-scale'}, String(highest), String(Math.floor(highest * 2 / 3)), String(Math.floor(highest / 3)), '0'), h('div', {className: 'chart-plot'}, bins.map((bin, i) => {
    const total = bin.success + bin.failure;
    return h('div', {className: 'chart-bar-slot', title: `${events.length ? shortTime(min + span * i / 12) : 'No data'} · ${bin.success} successes, ${bin.failure} failures`}, h('div', {className: 'chart-bar', style: {height: barHeight(total)}}, h('div', {className: 'chart-success', style: {height: `${total ? bin.success / total * 100 : 0}%`}}), h('div', {className: 'chart-failure', style: {height: `${total ? bin.failure / total * 100 : 0}%`}})), i % 3 === 0 || i === 11 ? h('span', {className: 'chart-tick'}, events.length ? shortTime(min + span * i / 12).slice(0, 5) : '—') : null);
  })));
  return h('section', {className: 'card'}, h('div', {className: 'card-head'}, h('div', {}, h('h2', {}, 'Authentication activity'), h('p', {className: 'small'}, 'Event volume across the dataset')), h('div', {className: 'legend'}, h('span', {}, h('i'), 'Success'), h('span', {className: 'failure'}, h('i'), 'Failure'))), plot, h('div', {className: 'chart-footer'}, h('span', {}, events.length ? fullTime(min).slice(0, 10) : 'No time range'), h('span', {}, '12 equal intervals · UTC')));
}
const rules = [
  {id: 'brute_force', title: 'Repeated login failures', short: 'Repeated failures', subtitle: 'ONE ACCOUNT · ONE SOURCE', symbol: 'lock', threshold: 'brute_force_threshold', window: 'brute_force_window_seconds', description: 'Find repeated failed authentications for the same source IP and account within a sliding time window.', thresholdLabel: 'Failed attempts', minimum: 1},
  {id: 'password_spray', title: 'Possible password spraying', short: 'Password spraying', subtitle: 'MANY ACCOUNTS · ONE SOURCE', symbol: 'users', threshold: 'spray_threshold', window: 'spray_window_seconds', description: 'Find a source IP failing authentication across multiple distinct accounts within a sliding time window.', thresholdLabel: 'Distinct accounts', minimum: 1},
  {id: 'success_after_failures', title: 'Success after failures', short: 'Success after failures', subtitle: 'FAILURES → SUCCESS', symbol: 'shield', threshold: 'success_threshold', window: 'success_window_seconds', description: 'Find a successful authentication preceded by failed attempts from the same IP against the same account.', thresholdLabel: 'Preceding failures', minimum: 1},
];
function ruleCoverage() {
  return h('section', {className: 'card'}, h('div', {className: 'card-head'}, h('div', {}, h('h2', {}, 'Detection coverage'), h('p', {className: 'small'}, 'Three focused rules. Traceable evidence.')), h('span', {className: 'tag'}, 'Active')), h('div', {className: 'coverage-list'}, rules.map(rule => h('div', {className: 'coverage-row'}, h('div', {className: 'rule-marker'}, icon(rule.symbol)), h('div', {className: 'coverage-copy'}, rule.short, h('div', {className: 'small'}, rule.subtitle)), h('span', {className: 'coverage-number'}, count(state.alerts.filter(alert => alert.rule_id === rule.id).length))))));
}
function emptyState(title, description, symbol = 'shield', action = null) {
  return h('div', {className: 'empty-state'}, h('div', {className: 'empty-icon'}, icon(symbol)), h('h3', {}, title), h('p', {}, description), action);
}
function searchField(placeholder, value, listener) {
  return h('label', {className: 'search-wrap'}, h('span', {className: 'screen-reader-only'}, placeholder), icon('search'), h('input', {type: 'search', placeholder, value, oninput: event => listener(event.target.value)}));
}
function alertSection() {
  const contents = h('div');
  const query = searchField('Search rule, account or source IP…', ui.alertQuery, value => {ui.alertQuery = value; renderAlertTable(contents);});
  const ruleSelect = h('select', {'aria-label': 'Filter by detection rule', value: ui.alertRule, onchange: event => {ui.alertRule = event.target.value; renderAlertTable(contents);}}, h('option', {value: ''}, 'All rules'), rules.map(rule => h('option', {value: rule.id}, rule.short)));
  const statusSelect = h('select', {'aria-label': 'Filter by investigation status', value: ui.alertStatus, onchange: event => {ui.alertStatus = event.target.value; renderAlertTable(contents);}}, h('option', {value: ''}, 'All statuses'), ['open', 'investigating', 'closed'].map(status => h('option', {value: status}, statusLabel(status))));
  renderAlertTable(contents);
  return h('section', {}, h('div', {className: 'section-heading'}, h('h2', {}, 'Investigation queue', h('span', {className: 'count-badge'}, count(state.alerts.length))), h('span', {className: 'section-note'}, 'Suspicious patterns · Human review required')), h('div', {className: 'card'}, h('div', {className: 'filters'}, query, ruleSelect, statusSelect), contents));
}
function renderAlertTable(target) {
  const query = ui.alertQuery.trim().toLowerCase();
  const alerts = state.alerts.filter(alert => (!ui.alertRule || alert.rule_id === ui.alertRule) && (!ui.alertStatus || (state.investigations[alert.id]?.status || 'open') === ui.alertStatus) && (!query || [alert.rule_name, alert.source_ip, ...alert.users].join(' ').toLowerCase().includes(query)));
  if (!alerts.length) {
    target.replaceChildren(emptyState(state.alerts.length ? 'No matching investigations' : 'No suspicious sequences detected', state.alerts.length ? 'Try changing your search or filters.' : state.dataset ? 'No rules matched the current data and thresholds. A clean result is not a guarantee of safe activity.' : 'Load a dataset to see evidence-backed alerts here. Every finding starts as a suspicion.'));
    return;
  }
  target.replaceChildren(h('div', {className: 'table-wrap'}, h('table', {}, h('thead', {}, h('tr', {}, ['Detection', 'Source IP', 'Evidence', 'Status', ''].map(label => h('th', {scope: 'col'}, label || h('span', {className: 'screen-reader-only'}, 'Investigate'))))), h('tbody', {}, alerts.map(alert => h('tr', {className: 'clickable-row'}, h('td', {}, h('div', {className: 'alert-title'}, h('span', {className: 'rule-dot'}), alert.rule_name), h('div', {className: 'alert-sub'}, `${shortTime(alert.start)} – ${shortTime(alert.end)} UTC · ${alert.users.length === 1 ? alert.users[0] : `${alert.users.length} accounts`}`)), h('td', {className: 'mono'}, alert.source_ip), h('td', {}, `${count(alert.evidence_ids.length)} events`), h('td', {}, badge(statusLabel(state.investigations[alert.id]?.status || 'open'), state.investigations[alert.id]?.status || 'open')), h('td', {}, h('button', {type: 'button', className: 'arrow-button', 'aria-label': `Investigate ${alert.rule_name} from ${alert.source_ip}`, onclick: () => openAlert(alert.id)}, 'Investigate', icon('arrow')))))))), h('div', {className: 'table-note'}, h('span', {}, `${count(alerts.length)} of ${count(state.alerts.length)} investigations`), h('span', {}, 'Every finding links to source lines')));
}
function overview() {
  const welcome = !state.dataset ? h('section', {className: 'welcome'}, h('div', {className: 'welcome-icon'}, icon('shield')), h('div', {}, h('h2', {}, 'Your next investigation starts here.'), h('p', {}, 'Explore a synthetic attack sequence, follow the source events, and record your assessment. Or bring your own authentication logs.')), button('Try suspicious activity', () => loadSample(state.samples.find(sample => /suspicious/i.test(sample.id))?.id || state.samples[0]?.id), 'primary', 'arrow')) : null;
  return [pageHeading('Authentication overview', 'Investigate identity. Follow the evidence.'), datasetToolbar(), validationNotice(), welcome, summaryStats(), h('div', {className: 'analysis-grid'}, activityTimeline(), ruleCoverage()), alertSection()];
}
function eventsPage() {
  const results = h('div');
  const change = () => {ui.eventPage = 0; renderEventTable(results);};
  const resultSelect = h('select', {'aria-label': 'Filter by authentication result', value: ui.eventResult, onchange: event => {ui.eventResult = event.target.value; change();}}, h('option', {value: ''}, 'All outcomes'), h('option', {value: 'success'}, 'Successful'), h('option', {value: 'failure'}, 'Failed'));
  const evidenceSelect = h('select', {'aria-label': 'Filter by evidence', value: ui.eventEvidence, onchange: event => {ui.eventEvidence = event.target.value; change();}}, h('option', {value: ''}, 'All events'), h('option', {value: 'linked'}, 'Linked to a detection'));
  renderEventTable(results);
  return [pageHeading('Event explorer', 'Inspect normalized events and the original source, one line at a time.', 'SOURCE EVIDENCE'), datasetToolbar(), validationNotice(), h('div', {className: 'card'}, h('div', {className: 'filters'}, searchField('Search user, source IP, host or line number…', ui.eventQuery, value => {ui.eventQuery = value; change();}), resultSelect, evidenceSelect), results)];
}
function renderEventTable(target) {
  const query = ui.eventQuery.trim().toLowerCase();
  const linked = new Set(state.alerts.flatMap(alert => alert.evidence_ids).map(String));
  const events = state.events.filter(event => (!ui.eventResult || event.result === ui.eventResult) && (!ui.eventEvidence || linked.has(String(event.id))) && (!query || [event.line_number, event.user, event.host, event.source_ip, event.timestamp].join(' ').toLowerCase().includes(query))).sort((a, b) => chronological(b, a));
  const size = 50; const pages = Math.max(1, Math.ceil(events.length / size)); ui.eventPage = Math.min(ui.eventPage, pages - 1);
  const displayed = events.slice(ui.eventPage * size, (ui.eventPage + 1) * size);
  if (!events.length) {target.replaceChildren(emptyState(state.events.length ? 'No events match these filters' : 'No events to explore', state.events.length ? 'Change the search or filters to find the source events you need.' : 'Upload a JSONL file or select a training dataset. Empty files contain zero events and zero alerts.', 'events')); return;}
  const changePage = offset => {ui.eventPage += offset; renderEventTable(target);};
  target.replaceChildren(h('div', {className: 'table-wrap'}, h('table', {}, h('thead', {}, h('tr', {}, ['Line', 'Time (UTC)', 'Host', 'Account', 'Source IP', 'Outcome'].map(label => h('th', {scope: 'col'}, label)))), h('tbody', {}, displayed.map(event => h('tr', {className: 'clickable-row'}, h('td', {}, h('button', {type: 'button', className: 'event-link', onclick: () => openEvent(event.id), 'aria-label': `View original event at line ${event.line_number}`}, `#${event.line_number}`)), h('td', {className: 'mono', title: fullTime(event.timestamp)}, fullTime(event.timestamp).replace(' UTC', '')), h('td', {}, event.host), h('td', {}, event.user), h('td', {className: 'mono'}, event.source_ip), h('td', {}, badge(event.result === 'success' ? 'Success' : 'Failure', event.result))))))), h('div', {className: 'table-note'}, h('span', {}, `${count(ui.eventPage * size + 1)}–${count(Math.min((ui.eventPage + 1) * size, events.length))} of ${count(events.length)} events · Click a line to inspect its source`), h('div', {className: 'pagination'}, h('button', {type: 'button', className: 'btn compact', disabled: ui.eventPage === 0, onclick: () => changePage(-1)}, 'Previous'), h('button', {type: 'button', className: 'btn compact', disabled: ui.eventPage >= pages - 1, onclick: () => changePage(1)}, 'Next'))));
}
function settingsPage() {
  const form = h('form', {onsubmit: async event => {
    event.preventDefault(); if (!form.reportValidity()) return;
    const settings = Object.fromEntries(Object.keys(defaults).map(key => [key, Number(form.elements.namedItem(key).value)]));
    await runAction(async () => {applyState(await request('/api/settings', {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(settings)}));}, 'Detection settings saved. All alerts recalculated.');
  }}, h('div', {className: 'settings-grid'}, rules.map(rule => h('section', {className: 'card setting-card'}, h('div', {className: 'setting-icon'}, icon(rule.symbol)), h('h3', {}, rule.title), h('p', {}, rule.description), h('label', {className: 'field'}, rule.thresholdLabel, h('input', {type: 'number', name: rule.threshold, min: rule.minimum, max: 10000, step: 1, required: true, value: state.settings[rule.threshold] ?? defaults[rule.threshold]}), h('span', {className: 'field-hint'}, `At least ${rule.minimum}; whole numbers only.`)), h('label', {className: 'field'}, 'Time window (seconds)', h('input', {type: 'number', name: rule.window, min: 1, max: 86400, step: 1, required: true, value: state.settings[rule.window] ?? defaults[rule.window]}), h('span', {className: 'field-hint'}, 'Inclusive boundaries · Up to 24 hours.'))))), h('div', {className: 'settings-footer'}, h('p', {}, 'Changes apply to the active dataset immediately after saving.'), h('div', {className: 'heading-actions'}, button('Restore defaults', () => {Object.entries(defaults).forEach(([key, value]) => {form.elements.namedItem(key).value = value;}); notify('Defaults restored in the form. Save to apply.');}), h('button', {type: 'submit', className: 'btn primary'}, icon('refresh'), 'Save & recalculate'))));
  return [pageHeading('Detection settings', 'Tune the thresholds. Make the assumptions explicit.', 'RULE CONFIGURATION'), h('div', {className: 'notice'}, h('strong', {}, 'A detection is a starting point, not a verdict.'), h('p', {}, 'Shared gateways, forgotten passwords, and stale service credentials can create similar patterns. Review the evidence and context.')), form];
}
function guidePage() {
  const sample = JSON.stringify({timestamp: '2026-01-15T09:00:00+05:00', host: 'lab-gateway', user: 'learner01', source_ip: '192.0.2.10', event_type: 'authentication', result: 'failure'}, null, 2);
  return [pageHeading('Learning guide', 'Build the habits behind a good authentication investigation.', 'PRACTICE WITH PURPOSE'), h('div', {className: 'guide-grid'}, h('section', {className: 'card guide-content'}, h('h2', {}, 'From a signal to an assessment'), h('ol', {}, h('li', {}, 'Load a training dataset or upload a UTF-8 JSONL file. Review rejected lines before interpreting the results.'), h('li', {}, 'Open a detection. Read its explanation, time window, account scope, and mapped ATT&CK technique.'), h('li', {}, 'Inspect each source event. Check the original line, order, hostname, and authentication outcome.'), h('li', {}, 'Record competing hypotheses and the context you still need. Set an investigation status and save your notes.'), h('li', {}, 'Export an HTML report containing the evidence, assessment, limitations, and suggested next steps.')), h('h3', {}, 'Three patterns, limited conclusions'), h('p', {}, 'Repeated failures may indicate guessing or a user struggling with a password. Failures across multiple users may indicate spraying or a shared proxy. A success after failures may indicate compromise, a corrected password, or a legitimate recovery.'), h('h3', {}, 'What this application does not observe'), h('p', {}, 'The imported logs cannot confirm intent, password contents, MFA outcome, device trust, geography, or the identity behind an IP address. BlueLens does not scan systems, collect live logs, or query external services.'), h('h3', {}, 'Practice beyond the first alert'), h('p', {}, 'Change a threshold and predict the result. Compare ordinary activity with suspicious sequences. Read docs/learning-guide.md in the project for detector design, tradeoffs, and three extension exercises.')), h('section', {className: 'card guide-content'}, h('h2', {}, 'JSONL input contract'), h('p', {}, 'One JSON object per line. All six fields below are required. Timestamp must include Z or a UTC offset; the source must be a valid IPv4 or IPv6 address.'), h('pre', {}, sample), h('p', {}, 'Use authentication as the event type, and success or failure as the result. The original event and line number remain attached to every valid record.'), h('h3', {}, 'Import limits'), h('p', {}, '2 MiB per file · 10,000 lines. Empty input produces zero events. Rejected lines are reported individually; valid lines can still be investigated.'), h('h3', {}, 'Safe synthetic data'), h('p', {}, 'Training scenarios use fictional accounts and documentation-only IP ranges. Expected outcomes are kept separately from detector inputs.'), h('h3', {}, 'Local persistence'), h('p', {}, 'The active dataset, rule settings, investigation status, and notes are stored in SQLite. The application needs no cloud account or external API.')))];
}
function render() {
  renderNavigation();
  const views = {overview, events: eventsPage, settings: settingsPage, guide: guidePage};
  const error = ui.error ? h('div', {className: 'error-banner', role: 'alert'}, h('span', {}, ui.error), button('Dismiss', () => {ui.error = ''; render();}, 'compact')) : null;
  $('#main').replaceChildren(...[error, ...views[ui.view]()].filter(Boolean));
  renderDrawer();
}
function openAlert(id) {ui.previousFocus = document.activeElement; ui.activeAlert = id; ui.activeEvent = null; renderDrawer();}
function openEvent(id) {ui.previousFocus = document.activeElement; ui.activeEvent = id; ui.activeAlert = null; renderDrawer();}
function closeDrawer() {ui.activeAlert = null; ui.activeEvent = null; renderDrawer(); if (ui.previousFocus?.isConnected) ui.previousFocus.focus();}
function detail(label, value, mono = false) {return h('div', {className: 'detail'}, h('dt', {}, label), h('dd', {className: mono ? 'mono' : ''}, value));}
function rawEvent(event, expanded = false) {
  return h('details', {className: 'raw-details', open: expanded}, h('summary', {}, `Original source · line ${event.line_number}`), h('pre', {className: 'raw-event'}, typeof event.raw_line === 'string' ? event.raw_line : JSON.stringify(event.raw, null, 2)));
}
function renderDrawer() {
  if (drawerCleanup) {drawerCleanup(); drawerCleanup = null;}
  const root = $('#drawer-root'); root.replaceChildren(); document.body.style.overflow = '';
  const alert = ui.activeAlert ? state.alerts.find(item => item.id === ui.activeAlert) : null;
  const event = ui.activeEvent !== null ? state.events.find(item => String(item.id) === String(ui.activeEvent)) : null;
  if (!alert && !event) return;
  const backdrop = h('div', {className: 'drawer-backdrop', onclick: closeDrawer});
  const dialog = h('section', {className: 'drawer', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'drawer-title'});
  const close = h('button', {type: 'button', className: 'icon-button', 'aria-label': 'Close investigation', onclick: closeDrawer}, icon('close'));
  dialog.append(h('div', {className: 'drawer-header'}, h('div', {}, h('div', {className: 'eyebrow'}, alert ? 'INVESTIGATION WORKSPACE' : 'ORIGINAL EVIDENCE'), h('h2', {id: 'drawer-title'}, alert ? alert.rule_name : `Source event · line ${event.line_number}`), alert ? badge(statusLabel(state.investigations[alert.id]?.status || 'open'), state.investigations[alert.id]?.status || 'open') : badge(event.result === 'success' ? 'Success' : 'Failure', event.result)), close));
  const body = h('div', {className: 'drawer-body'});
  if (alert) {
    const eventMap = new Map(state.events.map(item => [String(item.id), item]));
    const evidence = alert.evidence_ids.map(id => eventMap.get(String(id))).filter(Boolean).sort(chronological);
    const witnessIds = new Set((Array.isArray(alert.witness_ids) ? alert.witness_ids : []).map(String));
    const witness = evidence.filter(item => witnessIds.has(String(item.id)));
    const witnessFailures = witness.filter(item => item.result === 'failure');
    const witnessCount = alert.rule_id === 'password_spray' ? new Set(witnessFailures.map(item => item.user)).size : witnessFailures.length;
    const witnessMetric = alert.rule_id === 'password_spray' ? 'distinct accounts with failed logins' : alert.rule_id === 'success_after_failures' ? 'failed attempts followed by a successful sign-in' : 'failed attempts';
    const thresholdText = Number.isInteger(alert.threshold) && Number.isInteger(alert.window_seconds)
      ? `Required: at least ${count(alert.threshold)} ${alert.rule_id === 'password_spray' ? 'distinct accounts' : 'failures'} within ${count(alert.window_seconds)} seconds.` : '';
    const witnessSummary = witness.length ? h('div', {className: 'witness-summary'},
      h('strong', {}, 'Qualifying window'),
      h('p', {}, `${count(witnessCount)} ${witnessMetric}. ${thresholdText}`),
      h('p', {className: 'mono'}, `${fullTime(witness[0].timestamp)} → ${fullTime(witness.at(-1).timestamp)}`),
      h('p', {className: 'witness-caption'}, 'Highlighted source lines demonstrate one qualifying window. The full evidence interval may include overlapping windows.'),
      Number.isInteger(alert.peak_count) ? h('span', {className: 'witness-peak'}, `Peak qualifying count: ${count(alert.peak_count)}`) : null) : null;
    const mitre = alert.mitre && /^https:\/\/attack\.mitre\.org\/techniques\/[A-Za-z0-9/.-]+\/?$/.test(alert.mitre.url || '') ? h('a', {className: 'mitre-link', href: alert.mitre.url, target: '_blank', rel: 'noopener noreferrer'}, `${alert.mitre.id} · ${alert.mitre.name} ↗`) : null;
    body.append(h('section', {}, h('div', {className: 'suspicion'}, 'Suspicion requiring review. This sequence alone does not establish malicious intent or account compromise.'), h('p', {className: 'alert-explanation'}, alert.explanation), mitre, h('dl', {className: 'detail-grid'}, detail('Source IP', alert.source_ip, true), detail('Account scope', alert.users.join(', ')), detail('Evidence interval start', fullTime(alert.start)), detail('Evidence interval end', fullTime(alert.end)))));
    body.append(h('section', {}, h('h3', {}, 'Evidence timeline', h('span', {className: 'count-badge'}, count(evidence.length))), witnessSummary, evidence.map(item => h('div', {className: `evidence-item ${witnessIds.has(String(item.id)) ? 'witness' : ''}`}, h('div', {className: 'evidence-top'}, h('span', {className: 'mono'}, fullTime(item.timestamp)), h('span', {}, `Line ${item.line_number}`)), h('div', {className: 'evidence-info'}, badge(item.result === 'success' ? 'Success' : 'Failure', item.result), h('strong', {}, item.user), h('span', {}, item.host), witnessIds.has(String(item.id)) ? h('span', {className: 'witness-badge'}, 'Qualifying window') : null), rawEvent(item)))));
    const saved = state.investigations[alert.id] || {status: 'open', notes: ''};
    const draft = ui.drafts[alert.id] || {...saved}; ui.drafts[alert.id] = draft;
    const saveLabel = h('span', {className: 'save-label'}, draft.notes === saved.notes && draft.status === saved.status ? 'Stored locally in SQLite' : 'Unsaved changes');
    const status = h('select', {'aria-label': 'Investigation status', value: draft.status, onchange: e => {draft.status = e.target.value; saveLabel.textContent = 'Unsaved changes';}}, ['open', 'investigating', 'closed'].map(value => h('option', {value}, statusLabel(value))));
    const notes = h('textarea', {className: 'notes-area', 'aria-label': 'Analyst notes', rows: 5, maxlength: 20000, placeholder: 'Record your assessment, alternative explanations, and questions to investigate…', value: draft.notes || '', oninput: e => {draft.notes = e.target.value; saveLabel.textContent = 'Unsaved changes';}});
    const saveButton = button('Save investigation', async () => {
      saveButton.disabled = true;
      try {
        const result = await request(`/api/investigations/${encodeURIComponent(alert.id)}`, {method: 'PUT', headers: {'Content-Type': 'application/json'}, body: JSON.stringify({status: draft.status, notes: draft.notes})});
        state.investigations[alert.id] = {status: result.status ?? draft.status, notes: result.notes ?? draft.notes};
        delete ui.drafts[alert.id]; notify('Investigation saved.'); render();
      } catch (error) {notify(error.message, true); saveButton.disabled = false; saveLabel.textContent = 'Save failed. Your draft is still here.';}
    }, 'primary compact', 'check');
    body.append(h('section', {}, h('h3', {}, 'Analyst assessment'), h('label', {className: 'field'}, 'Investigation status', status), h('label', {className: 'field'}, 'Analyst notes', notes), h('div', {className: 'note-actions'}, saveLabel, saveButton)));
    dialog.append(body, h('div', {className: 'drawer-footer'}, h('span', {}, 'Save your assessment before exporting.'), h('a', {className: 'btn', href: `/api/reports/${encodeURIComponent(alert.id)}`, download: `bluelens-${alert.id}.html`}, icon('download'), 'Export report')));
  } else {
    body.append(h('section', {}, h('dl', {className: 'detail-grid'}, detail('Timestamp', fullTime(event.timestamp)), detail('Original line', String(event.line_number)), detail('Host', event.host), detail('Account', event.user), detail('Source IP', event.source_ip, true), detail('Event type', event.event_type)), rawEvent(event, true)));
    const alerts = state.alerts.filter(item => item.evidence_ids.map(String).includes(String(event.id)));
    body.append(h('section', {}, h('h3', {}, 'Related investigations', h('span', {className: 'count-badge'}, count(alerts.length))), alerts.length ? alerts.map(item => button(item.rule_name, () => {ui.activeEvent = null; ui.activeAlert = item.id; renderDrawer();}, 'subtle', 'arrow')) : h('p', {className: 'small'}, 'This event is not linked to any detection under the current settings.')));
    dialog.append(body, h('div', {className: 'drawer-footer'}, h('span', {}, 'Original content is displayed safely as text.'), button('Close', closeDrawer, 'compact')));
  }
  root.append(backdrop, dialog); document.body.style.overflow = 'hidden';
  close.focus();
  const onKey = e => {
    if (e.key === 'Escape') {e.preventDefault(); closeDrawer(); return;}
    if (e.key !== 'Tab') return;
    const focusable = [...dialog.querySelectorAll('button:not([disabled]),a[href],input,textarea,select,summary,[tabindex="0"]')].filter(el => el.getClientRects().length);
    const first = focusable[0], last = focusable.at(-1);
    if (e.shiftKey && document.activeElement === first) {e.preventDefault(); last?.focus();}
    else if (!e.shiftKey && document.activeElement === last) {e.preventDefault(); first?.focus();}
  };
  document.addEventListener('keydown', onKey);
  drawerCleanup = () => document.removeEventListener('keydown', onKey);
}
$('.brand').addEventListener('click', event => {event.preventDefault(); go('overview');});
request('/api/state').then(data => {applyState(data); render();}).catch(error => {ui.error = `${error.message} Refresh this page after starting the BlueLens server.`; render();});
