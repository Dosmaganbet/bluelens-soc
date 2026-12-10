/* BlueLens SOC — browser interface. Plain JavaScript, no build step, no dependencies.
 *
 * Every value that comes from a log line, a file name or an analyst note is
 * inserted as a text node or an attribute value. Nothing is parsed as HTML, and
 * styles are only ever set through the CSSOM, so the strict CSP holds.
 */
'use strict';

(() => {
  const STRINGS = window.BLUELENS_STRINGS;
  const PREFS = window.BLUELENS_PREFS;

  /* ================================================================ DOM */
  const $ = (selector, root = document) => root.querySelector(selector);
  const BOOLEAN_PROPS = new Set(['checked', 'disabled', 'hidden', 'open', 'required', 'selected', 'multiple', 'readOnly']);
  const SVG_NS = 'http://www.w3.org/2000/svg';

  function append(parent, children) {
    for (const child of children.flat(Infinity)) {
      if (child === undefined || child === null || child === false || child === true) continue;
      parent.append(child instanceof Node ? child : document.createTextNode(String(child)));
    }
    return parent;
  }

  function h(tag, props, ...children) {
    const el = document.createElement(tag);
    for (const [key, value] of Object.entries(props || {})) {
      if (value === undefined || value === null || key === 'value') continue;
      if (value === false && !BOOLEAN_PROPS.has(key)) continue;
      if (key === 'class') el.className = Array.isArray(value) ? value.filter(Boolean).join(' ') : value;
      else if (key === 'style') Object.assign(el.style, value);
      else if (key === 'dataset') Object.assign(el.dataset, value);
      else if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
      else if (BOOLEAN_PROPS.has(key)) el[key] = Boolean(value);
      else el.setAttribute(key, value === true ? '' : String(value));
    }
    append(el, children);
    if (props && Object.hasOwn(props, 'value') && props.value !== undefined) el.value = props.value;
    return el;
  }

  function svg(tag, attrs, ...children) {
    const el = document.createElementNS(SVG_NS, tag);
    for (const [key, value] of Object.entries(attrs || {})) {
      if (value === undefined || value === null || value === false) continue;
      if (key.startsWith('on') && typeof value === 'function') el.addEventListener(key.slice(2).toLowerCase(), value);
      else el.setAttribute(key, String(value));
    }
    return append(el, children);
  }

  const ICONS = {
    overview: ['M3 3h7v9H3z', 'M14 3h7v5h-7z', 'M14 12h7v9h-7z', 'M3 16h7v5H3z'],
    investigations: ['M12 3l8 3v6c0 4.6-3.4 8.4-8 9-4.6-.6-8-4.4-8-9V6z', 'M12 8v5', 'M12 16.5v.01'],
    events: ['M8 6h13', 'M8 12h13', 'M8 18h13', 'M3.5 6h.01', 'M3.5 12h.01', 'M3.5 18h.01'],
    datasets: ['M12 3c4.4 0 8 1.3 8 3s-3.6 3-8 3-8-1.3-8-3 3.6-3 8-3z', 'M4 6v6c0 1.7 3.6 3 8 3s8-1.3 8-3V6', 'M4 12v6c0 1.7 3.6 3 8 3s8-1.3 8-3v-6'],
    rules: ['M4 21v-7', 'M4 10V3', 'M12 21v-9', 'M12 8V3', 'M20 21v-5', 'M20 12V3', 'M1 14h6', 'M9 8h6', 'M17 16h6'],
    guide: ['M4 19.5A2.5 2.5 0 0 1 6.5 17H20', 'M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z'],
    upload: ['M12 15V3', 'M7 8l5-5 5 5', 'M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4'],
    download: ['M12 3v12', 'M7 10l5 5 5-5', 'M5 15v4a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-4'],
    search: ['M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M20 20l-4-4'],
    close: ['M6 6l12 12', 'M18 6L6 18'],
    arrowRight: ['M5 12h14', 'M13 6l6 6-6 6'],
    arrowLeft: ['M19 12H5', 'M11 6l-6 6 6 6'],
    chevronLeft: ['M15 6l-6 6 6 6'],
    chevronRight: ['M9 6l6 6-6 6'],
    chevronUp: ['M6 15l6-6 6 6'],
    chevronDown: ['M6 9l6 6 6-6'],
    external: ['M14 4h6v6', 'M10 14L20 4', 'M19 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V6a1 1 0 0 1 1-1h5'],
    copy: ['M9 9h11v11H9z', 'M5 15H4V4h11v1'],
    check: ['M5 12l5 5L20 7'],
    trash: ['M4 7h16', 'M10 11v6', 'M14 11v6', 'M6 7l1 13h10l1-13', 'M9 7V4h6v3'],
    sun: ['M12 17a5 5 0 1 0 0-10 5 5 0 0 0 0 10z', 'M12 1v2', 'M12 21v2', 'M4.2 4.2l1.4 1.4', 'M18.4 18.4l1.4 1.4', 'M1 12h2', 'M21 12h2', 'M4.2 19.8l1.4-1.4', 'M18.4 5.6l1.4-1.4'],
    moon: ['M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z'],
    keyboard: ['M3 6h18v12H3z', 'M7 10h.01', 'M11 10h.01', 'M15 10h.01', 'M7 14h10'],
    clock: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 7v5l3 2'],
    users: ['M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2', 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z', 'M22 21v-2a4 4 0 0 0-3-3.9', 'M16 3.1a4 4 0 0 1 0 7.8'],
    user: ['M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2', 'M12 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z'],
    network: ['M2 8.8a15 15 0 0 1 20 0', 'M5 12.6a10 10 0 0 1 14 0', 'M8.5 16.2a5 5 0 0 1 7 0', 'M12 20h.01'],
    server: ['M3 4h18v6H3z', 'M3 14h18v6H3z', 'M7 7h.01', 'M7 17h.01'],
    lock: ['M5 11h14v10H5z', 'M8 11V7a4 4 0 0 1 8 0v4'],
    key: ['M21 2l-2 2', 'M15.5 7.5l3 3L22 7l-3-3', 'M7.5 21a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11z', 'M11.4 12.6L19 5'],
    shield: ['M12 3l8 3v6c0 4.6-3.4 8.4-8 9-4.6-.6-8-4.4-8-9V6z', 'M9 12l2 2 4-4'],
    warning: ['M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z', 'M12 9v4', 'M12 17h.01'],
    info: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 16v-4', 'M12 8h.01'],
    file: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6'],
    template: ['M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z', 'M14 2v6h6', 'M8 13h8', 'M8 17h5'],
    windows: ['M3 5.5l7.5-1v7H3z', 'M13 4.2L21 3v8.5h-8z', 'M3 13.5h7.5v6.5L3 19z', 'M13 13.5h8V21l-8-1.1z'],
    refresh: ['M21 12a9 9 0 0 1-15.5 6.3L3 16', 'M3 12a9 9 0 0 1 15.5-6.3L21 8', 'M21 3v5h-5', 'M3 21v-5h5'],
    play: ['M7 4l13 8-13 8z'],
    history: ['M3 12a9 9 0 1 0 3-6.7L3 8', 'M3 3v5h5', 'M12 7v5l4 2'],
    filter: ['M3 4h18l-7 8.5V18l-4 2v-7.5z'],
    activity: ['M22 12h-4l-3 9L9 3l-3 9H2'],
    target: ['M12 22a10 10 0 1 0 0-20 10 10 0 0 0 0 20z', 'M12 18a6 6 0 1 0 0-12 6 6 0 0 0 0 12z', 'M12 14a2 2 0 1 0 0-4 2 2 0 0 0 0 4z'],
    pivot: ['M10 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14z', 'M21 21l-6-6', 'M10 7v6', 'M7 10h6'],
  };
  const RULE_ICONS = {brute_force: 'lock', password_spray: 'users', success_after_failures: 'key'};

  function icon(name, className = 'icon') {
    const el = svg('svg', {viewBox: '0 0 24 24', class: className, 'aria-hidden': 'true', focusable: 'false'});
    for (const d of ICONS[name] || ICONS.info) el.append(svg('path', {d}));
    return el;
  }

  /* ================================================================ preferences */
  const storage = {
    get(key) { try { return window.localStorage.getItem(`bluelens.${key}`); } catch { return null; } },
    set(key, value) { try { window.localStorage.setItem(`bluelens.${key}`, value); } catch { /* private mode */ } },
  };

  const ui = {
    lang: PREFS.lang,
    theme: PREFS.theme,
    drafts: {},
    busy: 0,
    mutating: false,
    lastFocus: null,
    observers: [],
    renderedView: null, // route key of the page currently in #main
    renderedName: null, // view name of that page; survives invalidate()
    renderedDrawer: null,
    drawerTarget: null,
    previewToken: 0,
  };

  /* ================================================================ i18n */
  function lookup(lang, key) {
    let value = STRINGS[lang];
    for (const part of key.split('.')) value = value?.[part];
    return value;
  }
  function raw(key) {
    return lookup(ui.lang, key) ?? lookup('en', key);
  }
  function fill(text, vars) {
    return String(text).replace(/\{(\w+)\}/g, (match, name) => (vars && name in vars ? String(vars[name]) : match));
  }
  function t(key, vars) {
    const value = raw(key);
    return typeof value === 'string' ? fill(value, vars) : key;
  }
  function tn(key, count, vars = {}) {
    const forms = raw(key);
    if (!forms || typeof forms !== 'object') return key;
    const rule = new Intl.PluralRules(localeTag()).select(count);
    return fill(forms[rule] ?? forms.other, {n: fmtNum(count), ...vars});
  }
  function localeTag() { return ui.lang === 'ru' ? 'ru-RU' : 'en-GB'; }

  /* ================================================================ formatting */
  const ISO_UTC = /^(\d{4}-\d\d-\d\d)T(\d\d:\d\d:\d\d)(?:\.(\d{1,6}))?Z$/;
  const fmtNum = value => Number(value || 0).toLocaleString(localeTag());
  const fmtPct = value => `${(Number(value) || 0).toLocaleString(localeTag(), {maximumFractionDigits: 1})}%`;

  function fmtTime(value) {
    if (!value) return '—';
    const match = String(value).match(ISO_UTC);
    if (match) return `${match[1]} ${match[2]}${match[3] ? `.${match[3]}` : ''} UTC`;
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? String(value) : `${date.toISOString().slice(0, 19).replace('T', ' ')} UTC`;
  }
  function fmtClock(value) {
    const date = new Date(value);
    return Number.isNaN(date.valueOf()) ? '—' : date.toISOString().slice(11, 19);
  }
  function fmtRelative(value) {
    const date = new Date(value);
    if (!value || Number.isNaN(date.valueOf())) return '—';
    const seconds = (date.valueOf() - Date.now()) / 1000;
    const format = new Intl.RelativeTimeFormat(localeTag(), {numeric: 'auto'});
    const units = [['year', 31536000], ['month', 2592000], ['week', 604800], ['day', 86400], ['hour', 3600], ['minute', 60]];
    for (const [unit, size] of units) if (Math.abs(seconds) >= size) return format.format(Math.round(seconds / size), unit);
    return t('time.justNow');
  }
  function fmtDuration(totalSeconds) {
    const seconds = Math.max(0, Math.round(Number(totalSeconds) || 0));
    if (seconds < 60) return t('time.s', {n: seconds});
    if (seconds < 3600) {
      const rest = seconds % 60;
      return t(rest ? 'time.ms' : 'time.m', {m: Math.floor(seconds / 60), s: rest});
    }
    const minutes = Math.floor((seconds % 3600) / 60);
    return t(minutes ? 'time.hm' : 'time.h', {h: Math.floor(seconds / 3600), m: minutes});
  }
  function fmtBytes(bytes) {
    if (bytes === null || bytes === undefined) return '—';
    if (bytes < 1024) return t('size.b', {n: bytes});
    if (bytes < 1024 * 1024) return t('size.kib', {n: (bytes / 1024).toLocaleString(localeTag(), {maximumFractionDigits: 1})});
    return t('size.mib', {n: (bytes / 1048576).toLocaleString(localeTag(), {maximumFractionDigits: 2})});
  }
  /** Sortable key that keeps microsecond precision (Date only keeps milliseconds). */
  function timeKey(value) {
    const match = String(value).match(ISO_UTC);
    return match ? `${match[1]}T${match[2]}.${(match[3] || '').padEnd(6, '0')}` : String(value);
  }
  const chronological = (a, b) => timeKey(a.timestamp).localeCompare(timeKey(b.timestamp)) || a.line_number - b.line_number;

  /* ================================================================ domain helpers */
  let state = blankState();
  let index = buildIndex(state);
  const SEVERITY_RANK = {high: 3, medium: 2, low: 1};
  const STATUSES = ['open', 'investigating', 'closed'];

  function blankState() {
    return {version: '', dataset: null, events: [], alerts: [], settings: {}, defaults: {}, rules: [], samples: [],
      datasets: [], investigations: {}, stats: {}, limits: {max_upload_bytes: 2097152, max_lines: 10000, max_notes: 20000},
      capabilities: {}, guidance: null, workspace: {}};
  }
  function buildIndex(current) {
    const linked = new Map();
    for (const alert of current.alerts) {
      for (const id of alert.evidence_ids) linked.set(id, [...(linked.get(id) || []), alert.id]);
    }
    return {
      events: new Map(current.events.map(event => [event.id, event])),
      alerts: new Map(current.alerts.map(alert => [alert.id, alert])),
      rules: new Map(current.rules.map(rule => [rule.id, rule])),
      linked,
    };
  }
  function guidance() { return state.guidance?.[ui.lang] || state.guidance?.en || {rules: {}, next_steps: []}; }
  function ruleCopy(ruleId) { return guidance().rules?.[ruleId] || {}; }
  function ruleName(ruleId) { return ruleCopy(ruleId).name || index.rules.get(ruleId)?.name || ruleId; }
  function ruleShort(ruleId) { return ruleCopy(ruleId).short || index.rules.get(ruleId)?.short_name || ruleId; }
  function explanation(alert) {
    const copy = ruleCopy(alert.rule_id);
    if (!copy.explanation) return alert.explanation;
    const parts = [fill(copy.explanation, {peak: alert.peak_count, window: alert.window_seconds, threshold: alert.threshold})];
    if (alert.rule_id !== 'success_after_failures') parts.push(guidance().consolidated);
    parts.push(guidance().hypothesis);
    return parts.join(' ');
  }
  const record = alertId => state.investigations[alertId] || {status: 'open', notes: '', updated_at: null, history: []};
  const statusOf = alertId => record(alertId).status || 'open';
  const label = (group, value) => t(`${group}.${value}`);

  function badge(group, value, text) {
    return h('span', {class: `badge ${group}-${value}`}, h('span', {class: 'badge-dot', 'aria-hidden': 'true'}), text ?? label(group, value));
  }

  /* ================================================================ API */
  async function api(path, {method = 'GET', json, body} = {}) {
    const options = {method, credentials: 'same-origin', headers: {}};
    if (json !== undefined) {
      options.body = JSON.stringify(json);
      options.headers['Content-Type'] = 'application/json';
    } else if (body !== undefined) {
      options.body = body;
      options.headers['Content-Type'] = 'application/octet-stream';
    }
    let response;
    try {
      response = await fetch(path, options);
    } catch {
      throw new Error(t('error.offline'));
    }
    let data = null;
    try { data = await response.json(); } catch { /* handled below */ }
    if (!response.ok) throw new Error(data?.error || t('error.status', {status: response.status}));
    if (data === null) throw new Error(t('error.unreadable', {status: response.status}));
    return data;
  }

  function setBusy(delta) {
    ui.busy = Math.max(0, ui.busy + delta);
    document.documentElement.classList.toggle('is-busy', ui.busy > 0);
    $('#main')?.setAttribute('aria-busy', ui.busy > 0 ? 'true' : 'false');
  }

  /** Run one state-changing request at a time; report the outcome as a toast. */
  async function mutate(work, success) {
    if (ui.mutating) return undefined;
    ui.mutating = true;
    setBusy(1);
    try {
      const result = await work();
      if (success) toast(typeof success === 'function' ? success(result) : success, 'success');
      return result;
    } catch (error) {
      toast(error.message || t('error.generic'), 'error');
      return undefined;
    } finally {
      ui.mutating = false;
      setBusy(-1);
    }
  }

  function applyState(data) {
    const previous = state.dataset?.id;
    state = {...blankState(), ...data};
    index = buildIndex(state);
    if (previous !== state.dataset?.id) ui.drafts = {};
    invalidate();
  }
  /** Force the next render to rebuild the page and the drawer from the current state. */
  function invalidate() {
    ui.renderedView = null;
    ui.renderedDrawer = null;
  }

  function dirtyDrafts() {
    return Object.entries(ui.drafts).filter(([id, draft]) => {
      const saved = record(id);
      return index.alerts.has(id) && (draft.notes !== (saved.notes || '') || draft.status !== (saved.status || 'open'));
    });
  }
  async function confirmDiscardDrafts() {
    const dirty = dirtyDrafts();
    if (!dirty.length) return true;
    return confirmDialog({title: t('drafts.title'), text: tn('drafts.text', dirty.length), confirm: t('drafts.discard'), tone: 'danger'});
  }

  async function loadDataset(work, successMessage) {
    if (!(await confirmDiscardDrafts())) return;
    const result = await mutate(async () => {
      const data = await work();
      applyState(data);
      return data;
    }, successMessage);
    if (result) go('overview');
    return result;
  }
  const loadedMessage = data => t('toast.loaded', {
    events: tn('count.events', data.stats.total), alerts: tn('count.alerts', data.alerts.length),
    errors: tn('count.rejected', data.dataset?.errors?.length || 0)});

  function loadSample(id) {
    return loadDataset(() => api(`/api/samples/${encodeURIComponent(id)}`, {method: 'POST'}), loadedMessage);
  }
  function uploadFile(file) {
    if (!file) return undefined;
    if (file.size > state.limits.max_upload_bytes) {
      toast(t('error.tooLarge', {size: fmtBytes(file.size), limit: fmtBytes(state.limits.max_upload_bytes)}), 'error');
      return undefined;
    }
    return loadDataset(() => api(`/api/upload?name=${encodeURIComponent(file.name)}`, {method: 'POST', body: file}), loadedMessage);
  }
  function activateDataset(id) {
    return loadDataset(() => api(`/api/datasets/${id}/activate`, {method: 'POST'}), loadedMessage);
  }
  async function deleteDataset(dataset) {
    const ok = await confirmDialog({title: t('datasets.deleteTitle'), text: t('datasets.deleteText', {name: dataset.name}),
      confirm: t('datasets.delete'), tone: 'danger'});
    if (!ok) return;
    const result = await mutate(() => api(`/api/datasets/${dataset.id}`, {method: 'DELETE'}), t('toast.deleted', {name: dataset.name}));
    if (result) {
      applyState(result);
      render();
    }
  }
  function pickFile() { $('#file-input').click(); }

  /* ================================================================ router */
  const VIEWS = ['overview', 'investigations', 'events', 'datasets', 'rules', 'guide'];
  const DRAWER_KEYS = ['alert', 'event', 'from'];

  function route() {
    const hash = location.hash.replace(/^#\/?/, '');
    const [path, query = ''] = hash.split('?');
    return {view: VIEWS.includes(path) ? path : 'overview', params: Object.fromEntries(new URLSearchParams(query))};
  }
  function hashFor(view, params = {}) {
    const query = new URLSearchParams(Object.entries(params).filter(([, value]) => value !== undefined && value !== null && value !== ''));
    const text = query.toString();
    return `#/${view}${text ? `?${text}` : ''}`;
  }
  function viewKey(current = route()) {
    const params = Object.fromEntries(Object.entries(current.params).filter(([key]) => !DRAWER_KEYS.includes(key)));
    return hashFor(current.view, params);
  }
  /** Navigate. Drawer changes push history so Back closes the drawer. */
  function go(view, params = {}, {replace = false, focus = false} = {}) {
    const hash = hashFor(view, params);
    if (hash !== location.hash) {
      if (replace) history.replaceState(history.state, '', hash);
      else history.pushState({bluelens: true, drawer: Boolean(params.alert || params.event)}, '', hash);
    }
    render({focus});
  }
  /** Update view parameters (filters) in place without a history entry or a full render. */
  function setParams(patch) {
    const current = route();
    const params = {...current.params, ...patch};
    for (const [key, value] of Object.entries(params)) if (value === '' || value === null || value === undefined) delete params[key];
    history.replaceState(history.state, '', hashFor(current.view, params));
    ui.renderedView = viewKey();
  }
  function withoutDrawer(params) {
    return Object.fromEntries(Object.entries(params).filter(([key]) => !DRAWER_KEYS.includes(key)));
  }

  /* ================================================================ generic components */
  function button({text, iconName, variant = '', onClick, title, type = 'button', disabled, attrs = {}}) {
    return h('button', {type, class: ['btn', variant && `btn-${variant}`.split(' ').join(' btn-')], onClick, title,
      disabled, 'aria-label': !text ? title : undefined, ...attrs}, iconName && icon(iconName), text && h('span', {}, text));
  }
  function iconButton(name, title, onClick, attrs = {}) {
    return h('button', {type: 'button', class: 'icon-btn', title, 'aria-label': title, onClick, ...attrs}, icon(name));
  }
  function linkButton({text, iconName, href, variant = '', download, title}) {
    return h('a', {class: ['btn', variant && `btn-${variant}`], href, download, title}, iconName && icon(iconName), h('span', {}, text));
  }
  function pageHead({eyebrow, title, subtitle, actions = []}) {
    return h('header', {class: 'page-head'},
      h('div', {class: 'page-head-text'},
        eyebrow && h('p', {class: 'eyebrow'}, eyebrow),
        h('h1', {class: 'page-title', tabindex: '-1'}, title),
        subtitle && h('p', {class: 'page-sub'}, subtitle)),
      actions.length ? h('div', {class: 'page-actions'}, actions) : null);
  }
  function card({title, subtitle, actions, body, className = '', footer, headIcon}) {
    return h('section', {class: ['card', className]},
      title && h('div', {class: 'card-head'},
        h('div', {class: 'card-head-text'},
          h('h2', {class: 'card-title'}, headIcon && icon(headIcon, 'icon card-title-icon'), title),
          subtitle && h('p', {class: 'card-sub'}, subtitle)),
        actions && h('div', {class: 'card-actions'}, actions)),
      body,
      footer && h('div', {class: 'card-foot'}, footer));
  }
  function emptyState({iconName = 'shield', title, text, actions = []}) {
    return h('div', {class: 'empty'},
      h('div', {class: 'empty-icon'}, icon(iconName)),
      h('h3', {class: 'empty-title'}, title),
      text && h('p', {class: 'empty-text'}, text),
      actions.length ? h('div', {class: 'empty-actions'}, actions) : null);
  }
  function notice({tone = 'info', title, text, children, iconName}) {
    const names = {info: 'info', warn: 'warning', danger: 'warning', success: 'check'};
    return h('div', {class: `notice notice-${tone}`, role: tone === 'danger' ? 'alert' : 'note'},
      icon(iconName || names[tone], 'icon notice-icon'),
      h('div', {class: 'notice-body'}, title && h('strong', {class: 'notice-title'}, title), text && h('p', {}, text), children));
  }
  function searchBox({placeholder, value, onInput, id}) {
    const input = h('input', {type: 'search', class: 'input', id, placeholder, value: value || '', autocomplete: 'off',
      spellcheck: 'false', 'aria-label': placeholder, 'data-search': 'true'});
    input.addEventListener('input', debounce(() => onInput(input.value), 160));
    return h('label', {class: 'search'}, icon('search', 'icon search-icon'), input,
      h('kbd', {class: 'kbd search-kbd', 'aria-hidden': 'true'}, '/'));
  }
  function selectBox({labelText, value, options, onChange, compact}) {
    return h('select', {class: ['select', compact && 'select-sm'], 'aria-label': labelText, title: labelText, value: value || '',
      onChange: event => onChange(event.target.value)},
      options.map(([optionValue, text]) => h('option', {value: optionValue}, text)));
  }
  function facts(items) {
    return h('dl', {class: 'facts'}, items.filter(Boolean).map(item => h('div', {class: ['fact', item.wide && 'fact-wide']},
      h('dt', {}, item.label),
      h('dd', {class: item.mono ? 'mono' : ''}, item.value, item.action))));
  }
  function codeBlock(text, {copyLabel, className = ''} = {}) {
    return h('div', {class: ['code', className]},
      h('pre', {class: 'code-pre'}, text),
      copyLabel && iconButton('copy', copyLabel, () => copyText(text), {class: 'icon-btn code-copy'}));
  }
  function jsonView(value) {
    const out = h('pre', {class: 'code-pre json'});
    const put = (text, kind) => out.append(kind ? h('span', {class: `json-${kind}`}, text) : document.createTextNode(text));
    const walk = (item, depth) => {
      const pad = '  '.repeat(depth);
      if (Array.isArray(item)) {
        if (!item.length) return put('[]', 'punct');
        put('[\n', 'punct');
        item.forEach((child, i) => { put(`${pad}  `); walk(child, depth + 1); put(i < item.length - 1 ? ',\n' : '\n', 'punct'); });
        return put(`${pad}]`, 'punct');
      }
      if (item && typeof item === 'object') {
        const entries = Object.entries(item);
        if (!entries.length) return put('{}', 'punct');
        put('{\n', 'punct');
        entries.forEach(([key, child], i) => {
          put(`${pad}  `);
          put(JSON.stringify(key), 'key');
          put(': ', 'punct');
          walk(child, depth + 1);
          put(i < entries.length - 1 ? ',\n' : '\n', 'punct');
        });
        return put(`${pad}}`, 'punct');
      }
      if (typeof item === 'string') return put(JSON.stringify(item), 'str');
      if (typeof item === 'number') return put(String(item), 'num');
      if (typeof item === 'boolean') return put(String(item), 'bool');
      return put('null', 'null');
    };
    walk(value, 0);
    return h('div', {class: 'code'}, out);
  }
  function stackedBar(parts, labelText) {
    const total = parts.reduce((sum, part) => sum + part.value, 0);
    return h('div', {class: 'stackbar', role: 'img', 'aria-label': labelText},
      parts.filter(part => part.value > 0).map(part => h('span', {class: `stackbar-part tone-${part.tone}`,
        style: {width: `${(part.value / Math.max(total, 1)) * 100}%`}, title: `${part.label}: ${fmtNum(part.value)}`})));
  }
  function legend(parts) {
    return h('ul', {class: 'legend'}, parts.map(part => h('li', {},
      h('span', {class: `legend-dot tone-${part.tone}`, 'aria-hidden': 'true'}), part.label,
      part.value === undefined ? null : h('strong', {}, fmtNum(part.value)))));
  }
  function debounce(fn, wait) {
    let timer;
    return (...args) => { clearTimeout(timer); timer = setTimeout(() => fn(...args), wait); };
  }

  async function copyText(text) {
    try {
      await navigator.clipboard.writeText(text);
    } catch {
      const area = h('textarea', {class: 'sr-only', readonly: 'readonly'});
      area.value = text;
      document.body.append(area);
      area.select();
      const copied = document.execCommand && document.execCommand('copy');
      area.remove();
      if (!copied) return toast(t('toast.copyFailed'), 'error');
    }
    toast(t('toast.copied'), 'success');
    return undefined;
  }

  /* ================================================================ toasts */
  function toast(message, tone = 'info', {action} = {}) {
    const holder = $('#toasts');
    const names = {success: 'check', error: 'warning', warn: 'warning', info: 'info'};
    const item = h('div', {class: `toast toast-${tone}`, role: tone === 'error' ? 'alert' : 'status'},
      icon(names[tone] || 'info', 'icon toast-icon'),
      h('p', {class: 'toast-text'}, message),
      action && h('button', {type: 'button', class: 'toast-action', onClick: () => { action.run(); dismiss(); }}, action.text),
      h('button', {type: 'button', class: 'toast-close', 'aria-label': t('common.dismiss'), onClick: () => dismiss()}, icon('close')));
    const dismiss = () => { item.classList.add('is-leaving'); setTimeout(() => item.remove(), 180); };
    holder.append(item);
    while (holder.children.length > 4) holder.firstElementChild.remove();
    setTimeout(dismiss, tone === 'error' || tone === 'warn' ? 9000 : 5000);
  }

  /* ================================================================ modal dialogs */
  const layers = [];

  function trapFocus(container, event) {
    if (event.key !== 'Tab') return;
    const focusable = [...container.querySelectorAll('a[href],button:not([disabled]),input:not([disabled]),select:not([disabled]),textarea:not([disabled]),summary,[tabindex="0"]')]
      .filter(el => el.getClientRects().length);
    if (!focusable.length) return;
    const first = focusable[0];
    const last = focusable.at(-1);
    if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); }
    else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); }
  }
  function lockScroll() {
    const drawer = Boolean($('#drawer-root').firstChild);
    document.documentElement.classList.toggle('has-overlay', layers.length > 0 || drawer);
    document.documentElement.classList.toggle('has-drawer', drawer);
  }

  function openModal({title, body, actions = [], size = 'md', onClose, initialFocus}) {
    const previous = document.activeElement;
    const titleId = `modal-title-${Date.now()}`;
    const dialog = h('section', {class: `modal modal-${size}`, role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': titleId});
    const backdrop = h('div', {class: 'modal-backdrop'}, dialog);
    const layer = {close: value => {
      const at = layers.indexOf(layer);
      if (at >= 0) layers.splice(at, 1);
      backdrop.remove();
      lockScroll();
      if (previous?.isConnected) previous.focus();
      onClose?.(value);
    }};
    backdrop.addEventListener('mousedown', event => { if (event.target === backdrop) layer.close(false); });
    dialog.addEventListener('keydown', event => trapFocus(dialog, event));
    append(dialog, [
      h('header', {class: 'modal-head'}, h('h2', {id: titleId, class: 'modal-title'}, title),
        iconButton('close', t('common.close'), () => layer.close(false))),
      h('div', {class: 'modal-body'}, body),
      actions.length ? h('footer', {class: 'modal-foot'}, actions.map(make => make(layer))) : null,
    ]);
    layers.push(layer);
    $('#modal-root').append(backdrop);
    lockScroll();
    // Prefer an input, then the first footer button (Cancel in confirmations), then Close.
    const target = [initialFocus, '.modal-body input', '.modal-foot .btn', '.icon-btn']
      .filter(Boolean).map(selector => dialog.querySelector(selector)).find(Boolean);
    target?.focus();
    return layer;
  }
  function confirmDialog({title, text, confirm, tone = 'primary'}) {
    return new Promise(resolve => {
      openModal({title, size: 'sm', onClose: resolve, body: h('p', {class: 'modal-text'}, text), actions: [
        layer => button({text: t('common.cancel'), onClick: () => layer.close(false)}),
        layer => button({text: confirm, variant: tone, onClick: () => layer.close(true)}),
      ]});
    });
  }
  function shortcutsDialog() {
    if (layers.length) return;
    const k = key => h('kbd', {class: 'kbd'}, key);
    const s = text => h('span', {class: 'shortcut-sep'}, text);
    const rows = [
      [[k('?')], t('keys.help')],
      [[k('/')], t('keys.search')],
      [[k('g'), s(t('keys.then')), k('o'), k('i'), k('e'), k('d'), k('r'), k('h')], t('keys.go')],
      [[k('j'), s('/'), k('k')], t('keys.nextPrev')],
      [[k('Ctrl'), s('+'), k('Enter')], t('keys.save')],
      [[k('u')], t('keys.upload')],
      [[k('t')], t('keys.theme')],
      [[k('Esc')], t('keys.close')],
    ];
    openModal({title: t('keys.title'), body: h('dl', {class: 'shortcuts'}, rows.map(([keys, text]) => h('div', {class: 'shortcut'},
      h('dt', {}, keys), h('dd', {}, text))))});
  }
  function windowsImportDialog() {
    const hours = h('input', {class: 'input', type: 'number', min: 1, max: 720, step: 1, value: 168, id: 'win-hours', required: true});
    const max = h('input', {class: 'input', type: 'number', min: 1, max: 10000, step: 1, value: 250, id: 'win-max', required: true});
    const form = h('form', {class: 'stack', id: 'windows-form'},
      h('p', {class: 'modal-text'}, t('windows.dialogText')),
      h('div', {class: 'field-row'},
        h('label', {class: 'field', for: 'win-hours'}, h('span', {class: 'field-label'}, t('windows.hours')), hours,
          h('span', {class: 'field-hint'}, t('windows.hoursHint'))),
        h('label', {class: 'field', for: 'win-max'}, h('span', {class: 'field-label'}, t('windows.max')), max,
          h('span', {class: 'field-hint'}, t('windows.maxHint')))),
      notice({tone: 'info', text: t('windows.readOnly')}));
    const layer = openModal({title: t('windows.dialogTitle'), body: form, actions: [
      layer => button({text: t('common.cancel'), onClick: () => layer.close(false)}),
      layer => button({text: t('windows.run'), iconName: 'windows', variant: 'primary', onClick: () => submit(layer)}),
    ]});
    form.addEventListener('submit', event => { event.preventDefault(); submit(layer); });
    async function submit(current) {
      if (!form.reportValidity()) return;
      current.close(true);
      if (!(await confirmDiscardDrafts())) return;
      toast(t('windows.running'), 'info');
      const result = await mutate(() => api('/api/windows/import', {method: 'POST', json: {hours: Number(hours.value), max_events: Number(max.value)}}));
      if (!result) return;
      applyState(result);
      const summary = result.windows_import;
      if (!summary.exported) {
        toast(t('windows.none', {hours: summary.hours}), 'warn');
        render();
        return;
      }
      toast(t('windows.done', {exported: fmtNum(summary.exported), examined: fmtNum(summary.examined)}) +
        (summary.limited ? ` ${t('windows.limited', {max: fmtNum(summary.max_events)})}` : ''), summary.limited ? 'warn' : 'success');
      go('overview');
    }
    return layer;
  }

  /* ================================================================ chrome */
  const NAV = [
    ['overview', 'overview'], ['investigations', 'investigations'], ['events', 'events'],
    ['datasets', 'datasets'], ['rules', 'rules'], ['guide', 'guide'],
  ];

  function openCount() { return state.alerts.filter(alert => statusOf(alert.id) !== 'closed').length; }

  function renderChrome(current) {
    document.documentElement.lang = ui.lang;
    document.title = `${t(`nav.${current.view}`)} · BlueLens SOC`;
    $('.skip-link').textContent = t('common.skip');
    const counts = {investigations: openCount(), events: state.events.length};
    const items = (compact) => NAV.map(([view, iconName]) => h('a', {
      class: ['nav-link', current.view === view && 'is-active'], href: hashFor(view),
      'aria-current': current.view === view ? 'page' : null, title: compact ? null : t(`nav.${view}`)},
      icon(iconName, 'icon nav-icon'), h('span', {class: 'nav-label'}, compact ? t(`nav.short.${view}`) : t(`nav.${view}`)),
      counts[view] ? h('span', {class: ['nav-badge', view === 'investigations' && 'nav-badge-alert'],
        'aria-label': view === 'investigations' ? tn('count.openCases', counts[view]) : tn('count.events', counts[view])},
      counts[view] > 999 ? '999+' : fmtNum(counts[view])) : null));
    $('#nav').replaceChildren(h('p', {class: 'nav-section'}, t('nav.workspace')), ...items(false));
    $('#mobile-nav').replaceChildren(...items(true));
    $('#sidebar-foot').replaceChildren(
      h('div', {class: 'privacy', title: t('chrome.offline')}, h('span', {class: 'privacy-dot', 'aria-hidden': 'true'}),
        h('span', {class: 'privacy-text'}, t('chrome.offline'))),
      h('p', {class: 'sidebar-note'}, t('chrome.localNote')),
      h('p', {class: 'sidebar-version', title: state.workspace?.path || ''}, `BlueLens SOC ${state.version ? `v${state.version}` : ''}`));

    $('#footer').replaceChildren(h('span', {}, t('chrome.tagline')), h('span', {}, t('chrome.utc')));
    const dataset = state.dataset;
    const chip = h('a', {class: ['dataset-chip', !dataset && 'is-empty'], href: hashFor('datasets'),
      title: dataset ? `${dataset.name} · SHA-256 ${dataset.id}` : t('chrome.noDataset')},
      icon('datasets', 'icon dataset-chip-icon'),
      h('span', {class: 'dataset-chip-text'},
        h('span', {class: 'dataset-chip-name'}, dataset ? dataset.name : t('chrome.noDataset')),
        h('span', {class: 'dataset-chip-meta'}, dataset ? tn('count.events', state.events.length) : t('chrome.choose'))));
    const langSwitch = h('div', {class: 'seg', role: 'group', 'aria-label': t('chrome.language')},
      ['en', 'ru'].map(code => h('button', {type: 'button', class: ['seg-btn', ui.lang === code && 'is-on'],
        'aria-pressed': ui.lang === code ? 'true' : 'false', onClick: () => setLanguage(code)}, code.toUpperCase())));
    const dark = ui.theme === 'dark';
    $('#topbar').replaceChildren(
      h('a', {class: 'topbar-brand', href: hashFor('overview'), 'aria-label': 'BlueLens SOC'}, brandMark()),
      h('div', {class: 'crumbs'}, h('span', {class: 'crumbs-root'}, t('nav.workspace')), h('span', {class: 'crumbs-sep', 'aria-hidden': 'true'}, '/'),
        h('span', {class: 'crumbs-current'}, t(`nav.${current.view}`))),
      h('div', {class: 'topbar-actions'}, chip, langSwitch,
        iconButton(dark ? 'sun' : 'moon', dark ? t('chrome.light') : t('chrome.dark'), toggleTheme),
        iconButton('keyboard', t('keys.title'), shortcutsDialog, {class: 'icon-btn hide-sm'})));
  }
  function brandMark() {
    return svg('svg', {viewBox: '0 0 32 32', class: 'brand-mark', 'aria-hidden': 'true'},
      svg('rect', {width: 32, height: 32, rx: 8, class: 'brand-mark-bg'}),
      svg('circle', {cx: 14, cy: 14, r: 6.5, fill: 'none', stroke: '#fff', 'stroke-width': 2.6}),
      svg('path', {d: 'M19 19l5.5 5.5', stroke: '#fff', 'stroke-width': 2.8, 'stroke-linecap': 'round'}));
  }
  function setLanguage(code) {
    ui.lang = code;
    storage.set('lang', code);
    invalidate();
    render();
  }
  function applyTheme(theme) {
    ui.theme = theme;
    document.documentElement.dataset.theme = theme;
    $('meta[name="theme-color"]')?.setAttribute('content', theme === 'dark' ? '#0a0f1c' : '#f3f5fa');
  }
  function toggleTheme() {
    applyTheme(ui.theme === 'dark' ? 'light' : 'dark');
    storage.set('theme', ui.theme);
    renderChrome(route());
  }
  // Follow the operating system until the analyst picks a theme explicitly.
  window.matchMedia?.('(prefers-color-scheme: light)').addEventListener?.('change', event => {
    if (storage.get('theme')) return;
    applyTheme(event.matches ? 'light' : 'dark');
    renderChrome(route());
  });

  /* ================================================================ overview */
  function validationNotice() {
    const errors = state.dataset?.errors || [];
    if (!errors.length) return null;
    const shown = errors.slice(0, 200);
    return notice({tone: 'warn', title: tn('validation.title', errors.length), text: t('validation.text'), children: h('details', {class: 'details'},
      h('summary', {}, t('validation.show')),
      h('ol', {class: 'error-list'}, shown.map(error => h('li', {},
        h('span', {class: 'error-line'}, t('validation.line', {n: error.line_number})), h('span', {}, error.message),
        error.raw_line ? h('code', {class: 'error-raw'}, error.raw_line.slice(0, 240)) : null))),
      errors.length > shown.length ? h('p', {class: 'muted'}, t('validation.more', {n: fmtNum(errors.length - shown.length)})) : null)});
  }

  function onboarding() {
    const scenario = state.samples.find(sample => sample.id === 'suspicious') || state.samples[0];
    const option = (iconName, title, text, action) => h('div', {class: 'start-option'},
      h('div', {class: 'start-icon'}, icon(iconName)), h('h3', {}, title), h('p', {}, text), action);
    return h('section', {class: 'card start'},
      h('div', {class: 'start-intro'},
        h('p', {class: 'eyebrow'}, t('start.eyebrow')),
        h('h2', {class: 'start-title'}, t('start.title')),
        h('p', {class: 'start-text'}, t('start.text'))),
      h('div', {class: 'start-grid'},
        option('play', t('start.sampleTitle'), t('start.sampleText'),
          scenario && button({text: t('start.sampleAction'), iconName: 'arrowRight', variant: 'primary', onClick: () => loadSample(scenario.id)})),
        option('upload', t('start.uploadTitle'), t('start.uploadText'), button({text: t('actions.upload'), iconName: 'upload', onClick: pickFile})),
        option('windows', t('start.windowsTitle'), t('start.windowsText'), state.capabilities.windows_import
          ? button({text: t('windows.run'), iconName: 'windows', onClick: windowsImportDialog})
          : linkButton({text: t('start.windowsAction'), iconName: 'arrowRight', href: hashFor('datasets')}))),
      h('ol', {class: 'start-steps'}, [1, 2, 3, 4].map(step => h('li', {}, h('span', {class: 'start-step-n'}, step), t(`start.step${step}`)))));
  }

  function kpi({labelText, value, foot, iconName, tone = '', extra}) {
    return h('div', {class: ['kpi', tone && `kpi-${tone}`]},
      h('div', {class: 'kpi-top'}, h('span', {class: 'kpi-label'}, labelText), h('span', {class: 'kpi-icon'}, icon(iconName))),
      h('div', {class: 'kpi-value'}, value),
      extra,
      h('div', {class: 'kpi-foot'}, foot));
  }

  function kpis() {
    const stats = state.stats;
    const open = state.alerts.filter(alert => statusOf(alert.id) !== 'closed');
    const high = open.filter(alert => alert.severity === 'high').length;
    const rate = stats.total ? (stats.failure / stats.total) * 100 : 0;
    return h('div', {class: 'kpis'},
      kpi({labelText: t('kpi.events'), value: fmtNum(stats.total), iconName: 'activity',
        extra: stackedBar([{value: stats.success, tone: 'success', label: t('result.success')}, {value: stats.failure, tone: 'failure', label: t('result.failure')}], t('kpi.split')),
        foot: t('kpi.eventsFoot', {success: fmtNum(stats.success), failure: fmtNum(stats.failure)})}),
      kpi({labelText: t('kpi.failureRate'), value: fmtPct(rate), iconName: 'lock', tone: rate >= 25 ? 'warn' : '',
        foot: tn('kpi.failedFoot', stats.failure)}),
      kpi({labelText: t('kpi.open'), value: fmtNum(open.length), iconName: 'investigations', tone: open.length ? 'alert' : 'ok',
        foot: open.length ? t('kpi.openFoot', {high: fmtNum(high), medium: fmtNum(open.length - high)}) : t('kpi.noOpen')}),
      kpi({labelText: t('kpi.accounts'), value: fmtNum(stats.users), iconName: 'users',
        foot: t('kpi.accountsFoot', {ips: tn('count.ips', stats.source_ips), hosts: tn('count.hosts', stats.hosts)})}));
  }

  const BUCKETS = [1, 5, 10, 15, 30, 60, 120, 300, 600, 900, 1800, 3600, 7200, 10800, 21600, 43200, 86400, 172800, 604800, 2592000];

  function activityCard() {
    const holder = h('div', {class: 'chart'});
    const tooltip = h('div', {class: 'chart-tip', role: 'presentation', hidden: true});
    const box = h('div', {class: 'chart-box'}, holder, tooltip);
    let lastWidth = 0;
    const draw = () => {
      const width = Math.round(holder.clientWidth || 720);
      if (width === lastWidth) return;
      lastWidth = width;
      holder.replaceChildren(buildChart(width, tooltip));
    };
    requestAnimationFrame(draw);
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(() => requestAnimationFrame(draw));
      observer.observe(holder);
      ui.observers.push(observer);
    }
    const stats = state.stats;
    const range = stats.first_seen ? `${fmtTime(stats.first_seen)} → ${fmtTime(stats.last_seen)}` : t('chart.noRange');
    return card({title: t('chart.title'), subtitle: range, className: 'chart-card', headIcon: 'activity',
      actions: legend([{tone: 'success', label: t('result.success'), value: stats.success || 0},
        {tone: 'failure', label: t('result.failure'), value: stats.failure || 0},
        ...(state.alerts.length ? [{tone: 'band', label: t('chart.lane')}] : [])]),
      body: box, footer: h('span', {class: 'muted'}, t('chart.footer'))});
  }

  /** Integer axis: about five steps of 1, 2 or 5 × 10^k, so every tick label is exact. */
  function niceScale(max) {
    if (max <= 5) return {top: Math.max(1, max), step: 1};
    const raw = max / 5;
    const power = 10 ** Math.floor(Math.log10(raw));
    const step = [1, 2, 5, 10].map(multiple => multiple * power).find(candidate => candidate >= raw);
    return {top: Math.ceil(max / step) * step, step};
  }
  const isoSeconds = time => new Date(time).toISOString().replace('.000Z', 'Z');

  function buildChart(width, tooltip) {
    const events = state.events.map(event => ({time: Date.parse(event.timestamp), result: event.result})).filter(item => Number.isFinite(item.time));
    const height = 236;
    const pad = {top: 26, right: 12, bottom: 30, left: 38};
    const plotW = Math.max(120, width - pad.left - pad.right);
    const plotH = height - pad.top - pad.bottom;
    const root = svg('svg', {viewBox: `0 0 ${width} ${height}`, width, height, class: 'chart-svg', role: 'img',
      'aria-label': events.length ? t('chart.aria', {n: fmtNum(events.length), from: fmtTime(state.stats.first_seen), to: fmtTime(state.stats.last_seen)}) : t('chart.empty')});
    if (!events.length) {
      root.append(svg('text', {x: width / 2, y: height / 2, 'text-anchor': 'middle', class: 'chart-empty'}, t('chart.empty')));
      return root;
    }
    const min = Math.min(...events.map(item => item.time));
    const max = Math.max(...events.map(item => item.time));
    const span = Math.max((max - min) / 1000, 1);
    const size = (BUCKETS.find(seconds => span / seconds <= 36) || BUCKETS.at(-1)) * 1000;
    const start = Math.floor(min / size) * size;
    const count = Math.floor((max - start) / size) + 1;
    const bins = Array.from({length: count}, (_, i) => ({from: start + i * size, success: 0, failure: 0}));
    for (const item of events) bins[Math.min(count - 1, Math.floor((item.time - start) / size))][item.result === 'failure' ? 'failure' : 'success'] += 1;
    const {top, step} = niceScale(Math.max(...bins.map(bin => bin.success + bin.failure)));
    const slot = plotW / count;
    const barW = Math.max(2, Math.min(28, slot * 0.7));
    const y = value => pad.top + plotH - (value / top) * plotH;
    const ticks = Array.from({length: top / step + 1}, (_, i) => i * step);
    for (const tick of ticks) {
      root.append(svg('line', {x1: pad.left, x2: pad.left + plotW, y1: y(tick), y2: y(tick), class: tick ? 'chart-grid' : 'chart-axis'}));
      root.append(svg('text', {x: pad.left - 8, y: y(tick) + 4, 'text-anchor': 'end', class: 'chart-label'}, fmtNum(tick)));
    }
    // Alert spans cover exactly the bars of the intervals that hold their first and last event;
    // overlapping spans are packed into up to three rows of the lane above the plot.
    const binOf = time => Math.min(count - 1, Math.max(0, Math.floor((time - start) / size)));
    const barLeft = i => pad.left + slot * i + slot / 2 - barW / 2;
    const rows = [];
    const bands = [...state.alerts].sort((a, b) => timeKey(a.start).localeCompare(timeKey(b.start))).map(alert => {
      const first = binOf(Date.parse(alert.start));
      const last = binOf(Date.parse(alert.end));
      const x1 = barLeft(first) - 2;
      const width = barLeft(last) + barW - barLeft(first) + 4;
      let row = rows.findIndex(end => end + 3 <= x1);
      if (row < 0) row = Math.min(rows.length, 2);
      rows[row] = Math.max(rows[row] ?? 0, x1 + width);
      return {alert, x1, width, row};
    });
    for (const {alert, x1, width, row} of bands) {
      const label = `${ruleName(alert.rule_id)} · ${alert.source_ip} · ${fmtClock(alert.start)}–${fmtClock(alert.end)} UTC`;
      root.append(svg('rect', {x: x1, y: pad.top, width, height: plotH, class: `chart-span sev-${alert.severity}`}));
      root.append(svg('rect', {x: x1, y: 6 + row * 6, width, height: 4, rx: 2, class: `chart-band sev-${alert.severity}`,
        onClick: () => openAlert(alert.id)}, svg('title', {}, label)));
    }
    const multiDay = (max - min) > 86400000 * 1.5;
    const labelEvery = Math.max(1, Math.ceil(count / Math.max(2, Math.floor(plotW / 86))));
    bins.forEach((bin, i) => {
      const cx = pad.left + slot * i + slot / 2;
      const total = bin.success + bin.failure;
      if (total) {
        const successH = (bin.success / top) * plotH;
        const failureH = (bin.failure / top) * plotH;
        if (bin.success) root.append(svg('rect', {x: cx - barW / 2, y: y(bin.success), width: barW, height: successH, rx: Math.min(3, barW / 3), class: 'chart-bar tone-success'}));
        if (bin.failure) root.append(svg('rect', {x: cx - barW / 2, y: y(total), width: barW, height: Math.max(failureH - (bin.success ? 1 : 0), 1), rx: Math.min(3, barW / 3), class: 'chart-bar tone-failure'}));
      }
      if (i % labelEvery === 0) {
        const date = new Date(bin.from).toISOString();
        root.append(svg('text', {x: cx, y: height - 10, 'text-anchor': 'middle', class: 'chart-label'},
          multiDay ? `${date.slice(5, 10)} ${date.slice(11, 16)}` : date.slice(11, size < 60000 ? 19 : 16)));
      }
      const hit = svg('rect', {x: pad.left + slot * i, y: pad.top, width: slot, height: plotH, class: 'chart-hit',
        onMouseenter: () => {
          tooltip.replaceChildren(
            h('strong', {}, `${fmtTime(isoSeconds(bin.from)).replace(' UTC', '')} – ${fmtClock(bin.from + size)} UTC`),
            h('span', {class: 'tip-row'}, h('i', {class: 'legend-dot tone-success'}), `${t('result.success')}: ${fmtNum(bin.success)}`),
            h('span', {class: 'tip-row'}, h('i', {class: 'legend-dot tone-failure'}), `${t('result.failure')}: ${fmtNum(bin.failure)}`),
            total ? h('span', {class: 'tip-hint'}, t('chart.drill')) : null);
          tooltip.hidden = false;
          const left = Math.min(Math.max(cx - 90, 4), width - 184);
          Object.assign(tooltip.style, {left: `${left}px`, top: `${Math.max(4, y(total) - 96)}px`});
        },
        onMouseleave: () => { tooltip.hidden = true; },
        onClick: () => {
          if (total) go('events', {from: isoSeconds(bin.from), to: isoSeconds(bin.from + size), sort: 'asc'});
        },
      });
      root.append(hit);
    });
    return root;
  }

  function casesCard() {
    const counts = Object.fromEntries(STATUSES.map(status => [status, state.alerts.filter(alert => statusOf(alert.id) === status).length]));
    const parts = [{tone: 'open', value: counts.open, label: label('status', 'open')},
      {tone: 'investigating', value: counts.investigating, label: label('status', 'investigating')},
      {tone: 'closed', value: counts.closed, label: label('status', 'closed')}];
    const rows = state.rules.map(rule => {
      const total = state.alerts.filter(alert => alert.rule_id === rule.id).length;
      return h('li', {class: 'coverage-row'},
        h('span', {class: 'coverage-icon'}, icon(RULE_ICONS[rule.id] || 'target')),
        h('span', {class: 'coverage-text'}, h('span', {class: 'coverage-name'}, ruleShort(rule.id)),
          h('span', {class: 'coverage-sub'}, `${rule.mitre.id} · ${ruleCopy(rule.id).subtitle || ''}`)),
        h('a', {class: ['coverage-count', total && 'has-hits'], href: hashFor('investigations', {rule: rule.id}),
          'aria-label': `${ruleShort(rule.id)}: ${tn('count.alerts', total)}`}, fmtNum(total)));
    });
    return card({title: t('cases.title'), subtitle: tn('count.alerts', state.alerts.length), headIcon: 'investigations', className: 'cases-card',
      body: h('div', {class: 'card-body stack'},
        stackedBar(parts, t('cases.aria')), legend(parts),
        h('h3', {class: 'subhead'}, t('cases.coverage')),
        h('ul', {class: 'coverage'}, rows))});
  }

  function topCard({title, subtitle, key, iconName, pivot}) {
    const totals = new Map();
    for (const event of state.events) {
      const entry = totals.get(event[key]) || {failure: 0, success: 0};
      entry[event.result] += 1;
      totals.set(event[key], entry);
    }
    const rows = [...totals.entries()].filter(([, entry]) => entry.failure)
      .sort((a, b) => b[1].failure - a[1].failure || (b[1].failure + b[1].success) - (a[1].failure + a[1].success) || String(a[0]).localeCompare(String(b[0])))
      .slice(0, 6);
    const peak = Math.max(1, ...rows.map(([, entry]) => entry.failure));
    const body = rows.length ? h('ol', {class: 'toplist'}, rows.map(([value, entry]) => h('li', {class: 'toplist-row'},
      h('a', {class: ['toplist-name', key === 'source_ip' && 'mono'], href: hashFor('events', {[pivot]: value}), title: t('top.pivot', {value})}, value),
      h('span', {class: 'toplist-bar', 'aria-hidden': 'true'}, h('span', {class: 'toplist-fill', style: {width: `${(entry.failure / peak) * 100}%`}})),
      h('span', {class: 'toplist-num'}, h('strong', {}, fmtNum(entry.failure)), h('span', {class: 'muted'}, ` / ${fmtNum(entry.failure + entry.success)}`)))))
      : h('p', {class: 'card-empty'}, t('top.none'));
    return card({title, subtitle, headIcon: iconName, body: h('div', {class: 'card-body'}, body)});
  }

  function viewOverview() {
    const actions = [];
    if (state.dataset) {
      actions.push(linkButton({text: t('actions.summary'), iconName: 'download', href: `/api/reports/summary?lang=${ui.lang}`,
        download: 'bluelens-summary.html', title: t('actions.summaryHint')}));
    }
    actions.push(button({text: t('actions.upload'), iconName: 'upload', variant: 'primary', onClick: pickFile}));
    const head = pageHead({eyebrow: t('overview.eyebrow'), title: t('overview.title'),
      subtitle: state.dataset ? t('overview.subtitleDataset', {name: state.dataset.name}) : t('overview.subtitle'), actions});
    if (!state.dataset) return [head, onboarding()];
    const queue = sortAlerts(state.alerts.filter(alert => statusOf(alert.id) !== 'closed'), 'priority').slice(0, 5);
    return [head, validationNotice(),
      !state.events.length ? notice({tone: 'info', title: t('overview.emptyTitle'), text: t('overview.emptyText')}) : null,
      kpis(),
      h('div', {class: 'grid grid-main'}, activityCard(), casesCard()),
      card({title: t('overview.queue'), subtitle: t('overview.queueSub'), headIcon: 'target', className: 'queue-card',
        actions: [linkButton({text: t('overview.viewAll'), iconName: 'arrowRight', href: hashFor('investigations'), variant: 'ghost'})],
        body: queue.length ? alertTable(queue, {compact: true}) : emptyState({iconName: 'shield',
          title: state.alerts.length ? t('overview.allClosed') : t('alerts.noneTitle'),
          text: state.alerts.length ? t('overview.allClosedText') : t('alerts.noneText')})}),
      h('div', {class: 'grid grid-2'},
        topCard({title: t('top.sources'), subtitle: t('top.sourcesSub'), key: 'source_ip', iconName: 'network', pivot: 'ip'}),
        topCard({title: t('top.accounts'), subtitle: t('top.accountsSub'), key: 'user', iconName: 'user', pivot: 'user'}))];
  }

  /* ================================================================ investigations */
  function sortAlerts(alerts, order) {
    const newest = (a, b) => timeKey(b.start).localeCompare(timeKey(a.start));
    const sorters = {
      priority: (a, b) => (statusOf(a.id) === 'closed') - (statusOf(b.id) === 'closed')
        || SEVERITY_RANK[b.severity] - SEVERITY_RANK[a.severity] || newest(a, b),
      newest,
      oldest: (a, b) => -newest(a, b),
      evidence: (a, b) => b.evidence_ids.length - a.evidence_ids.length || newest(a, b),
    };
    return [...alerts].sort(sorters[order] || sorters.priority);
  }
  function filterAlerts(params) {
    const query = (params.q || '').trim().toLowerCase();
    return sortAlerts(state.alerts.filter(alert => (!params.rule || alert.rule_id === params.rule)
      && (!params.severity || alert.severity === params.severity)
      && (!params.status || statusOf(alert.id) === params.status)
      && (!query || [ruleName(alert.rule_id), alert.rule_name, alert.source_ip, alert.mitre.id, ...alert.users, ...(alert.hosts || [])]
        .join(' ').toLowerCase().includes(query))), params.sort);
  }

  function alertTable(alerts, {compact = false} = {}) {
    const headers = [t('alerts.col.severity'), t('alerts.col.detection'), t('alerts.col.source'), t('alerts.col.evidence'),
      compact ? null : t('alerts.col.technique'), t('alerts.col.status'), compact ? null : t('alerts.col.updated')].filter(Boolean);
    return h('div', {class: 'table-wrap'}, h('table', {class: 'table table-alerts'},
      h('thead', {}, h('tr', {}, headers.map(text => h('th', {scope: 'col'}, text)), h('th', {scope: 'col'}, h('span', {class: 'sr-only'}, t('alerts.open'))))),
      h('tbody', {}, alerts.map(alert => {
        const saved = record(alert.id);
        const draft = ui.drafts[alert.id];
        const dirty = draft && (draft.notes !== (saved.notes || '') || draft.status !== (saved.status || 'open'));
        const row = h('tr', {class: 'row-link', onClick: event => { if (!event.target.closest('a,button')) openAlert(alert.id); }},
          h('td', {}, badge('sev', alert.severity)),
          h('td', {class: 'cell-main'},
            h('button', {type: 'button', class: 'row-title', onClick: () => openAlert(alert.id)}, ruleName(alert.rule_id)),
            h('span', {class: 'row-sub'}, `${fmtClock(alert.start)}–${fmtClock(alert.end)} UTC · `,
              alert.users.length === 1 ? alert.users[0] : tn('count.accounts', alert.users.length),
              dirty ? h('span', {class: 'draft-tag'}, t('alerts.draft')) : null)),
          h('td', {class: 'mono'}, alert.source_ip),
          h('td', {class: 'num'}, fmtNum(alert.evidence_ids.length)),
          compact ? null : h('td', {}, h('span', {class: 'tag'}, alert.mitre.id)),
          h('td', {}, badge('status', statusOf(alert.id))),
          compact ? null : h('td', {class: 'muted nowrap', title: saved.updated_at ? fmtTime(saved.updated_at) : ''}, saved.updated_at ? fmtRelative(saved.updated_at) : '—'),
          h('td', {class: 'cell-action'}, icon('chevronRight')));
        return row;
      }))));
  }

  function viewInvestigations(current) {
    const params = current.params;
    const results = h('div', {class: 'results'});
    const refresh = () => { results.replaceChildren(...investigationResults(route().params)); };
    const update = patch => { setParams(patch); refresh(); };
    const toolbar = h('div', {class: 'toolbar'},
      searchBox({placeholder: t('alerts.search'), value: params.q, onInput: value => update({q: value})}),
      selectBox({labelText: t('alerts.filter.rule'), value: params.rule, onChange: value => update({rule: value}),
        options: [['', t('alerts.filter.allRules')], ...state.rules.map(rule => [rule.id, ruleShort(rule.id)])]}),
      selectBox({labelText: t('alerts.filter.severity'), value: params.severity, onChange: value => update({severity: value}),
        options: [['', t('alerts.filter.allSeverities')], ['high', label('sev', 'high')], ['medium', label('sev', 'medium')]]}),
      selectBox({labelText: t('alerts.filter.status'), value: params.status, onChange: value => update({status: value}),
        options: [['', t('alerts.filter.allStatuses')], ...STATUSES.map(status => [status, label('status', status)])]}),
      selectBox({labelText: t('alerts.sort.label'), value: params.sort || 'priority', onChange: value => update({sort: value}),
        options: ['priority', 'newest', 'oldest', 'evidence'].map(order => [order, t(`alerts.sort.${order}`)])}));
    refresh();
    const actions = state.dataset ? [
      linkButton({text: t('actions.alertsCsv'), iconName: 'download', href: '/api/export/alerts.csv', download: 'bluelens-alerts.csv'}),
      linkButton({text: t('actions.summary'), iconName: 'download', href: `/api/reports/summary?lang=${ui.lang}`, download: 'bluelens-summary.html', variant: 'primary'}),
    ] : [];
    return [pageHead({eyebrow: t('alerts.eyebrow'), title: t('alerts.title'), subtitle: t('alerts.subtitle'), actions}),
      card({className: 'card-flush', body: h('div', {}, toolbar, results)})];
  }

  function investigationResults(params) {
    if (!state.dataset) {
      return [emptyState({iconName: 'datasets', title: t('alerts.noDatasetTitle'), text: t('alerts.noDatasetText'),
        actions: [linkButton({text: t('nav.datasets'), iconName: 'arrowRight', href: hashFor('datasets'), variant: 'primary'})]})];
    }
    const alerts = filterAlerts(params);
    if (!alerts.length) {
      const filtered = state.alerts.length > 0;
      return [emptyState({iconName: filtered ? 'filter' : 'shield', title: filtered ? t('alerts.noMatchTitle') : t('alerts.noneTitle'),
        text: filtered ? t('alerts.noMatchText') : t('alerts.noneText'),
        actions: filtered ? [button({text: t('common.clearFilters'), onClick: () => go('investigations', {}, {replace: true})})] : []})];
    }
    return [alertTable(alerts), h('div', {class: 'table-foot'},
      h('span', {}, t('alerts.showing', {shown: fmtNum(alerts.length), total: fmtNum(state.alerts.length)})),
      h('span', {class: 'muted'}, t('alerts.footNote')))];
  }

  /* ================================================================ events */
  function filterEvents(params) {
    const query = (params.q || '').trim().toLowerCase();
    const from = params.from ? Date.parse(params.from) : NaN;
    const to = params.to ? Date.parse(params.to) : NaN;
    const evidence = params.of ? new Set(index.alerts.get(params.of)?.evidence_ids || []) : null;
    const list = state.events.filter(event => (!params.result || event.result === params.result)
      && (params.linked !== '1' || index.linked.has(event.id))
      && (!params.ip || event.source_ip === params.ip)
      && (!params.user || event.user === params.user)
      && (!params.host || event.host === params.host)
      && (!evidence || evidence.has(event.id))
      && (Number.isNaN(from) || Date.parse(event.timestamp) >= from)
      && (Number.isNaN(to) || Date.parse(event.timestamp) < to)
      && (!query || `${event.line_number} ${event.user} ${event.host} ${event.source_ip} ${event.timestamp}`.toLowerCase().includes(query)));
    return list.sort(params.sort === 'asc' ? chronological : (a, b) => chronological(b, a));
  }

  function viewEvents(current) {
    const params = current.params;
    const results = h('div', {class: 'results'});
    const chips = h('div', {class: 'chips'});
    const exportLink = linkButton({text: t('actions.eventsCsv'), iconName: 'download', href: '#', download: 'bluelens-events.csv', title: t('actions.eventsCsvHint')});
    const refresh = () => {
      const now = route().params;
      results.replaceChildren(...eventResults(now, refresh));
      chips.replaceChildren(...pivotChips(now, refresh));
      const query = new URLSearchParams(Object.entries({q: now.q, result: now.result, linked: now.linked, ip: now.ip, user: now.user})
        .filter(([, value]) => value));
      exportLink.href = `/api/export/events.csv${query.toString() ? `?${query}` : ''}`;
      exportLink.hidden = !state.dataset || Boolean(now.host || now.of || now.from || now.to);
    };
    const update = patch => { setParams({...patch, page: ''}); refresh(); };
    const toolbar = h('div', {class: 'toolbar'},
      searchBox({placeholder: t('events.search'), value: params.q, onInput: value => update({q: value})}),
      selectBox({labelText: t('events.filter.result'), value: params.result, onChange: value => update({result: value}),
        options: [['', t('events.filter.allResults')], ['success', label('result', 'success')], ['failure', label('result', 'failure')]]}),
      selectBox({labelText: t('events.filter.linked'), value: params.linked, onChange: value => update({linked: value}),
        options: [['', t('events.filter.allEvents')], ['1', t('events.filter.linkedOnly')]]}),
      selectBox({labelText: t('events.pageSize'), value: params.size || '50', onChange: value => update({size: value}),
        options: [['25', t('events.perPage', {n: 25})], ['50', t('events.perPage', {n: 50})], ['100', t('events.perPage', {n: 100})]]}));
    refresh();
    return [pageHead({eyebrow: t('events.eyebrow'), title: t('events.title'), subtitle: t('events.subtitle'), actions: state.dataset ? [exportLink] : []}),
      validationNotice(),
      card({className: 'card-flush', body: h('div', {}, toolbar, chips, results)})];
  }

  function pivotChips(params, refresh) {
    const chip = (text, keys) => h('span', {class: 'chip'}, icon('filter', 'icon chip-icon'), text,
      h('button', {type: 'button', class: 'chip-remove', 'aria-label': t('events.removeFilter', {filter: text}),
        onClick: () => { setParams(Object.fromEntries(keys.map(key => [key, '']))); refresh(); }}, icon('close')));
    const list = [];
    if (params.ip) list.push(chip(t('events.chip.ip', {value: params.ip}), ['ip']));
    if (params.user) list.push(chip(t('events.chip.user', {value: params.user}), ['user']));
    if (params.host) list.push(chip(t('events.chip.host', {value: params.host}), ['host']));
    if (params.of) {
      const alert = index.alerts.get(params.of);
      list.push(chip(t('events.chip.alert', {value: alert ? ruleShort(alert.rule_id) : params.of}), ['of']));
    }
    if (params.from || params.to) list.push(chip(t('events.chip.time', {from: fmtTime(params.from), to: fmtClock(params.to)}), ['from', 'to']));
    return list;
  }

  function eventResults(params, refresh) {
    if (!state.dataset) {
      return [emptyState({iconName: 'events', title: t('events.noDatasetTitle'), text: t('events.noDatasetText'),
        actions: [linkButton({text: t('nav.datasets'), iconName: 'arrowRight', href: hashFor('datasets'), variant: 'primary'})]})];
    }
    const events = filterEvents(params);
    if (!events.length) {
      return [emptyState({iconName: 'filter', title: state.events.length ? t('events.noMatchTitle') : t('events.noneTitle'),
        text: state.events.length ? t('events.noMatchText') : t('events.noneText'),
        actions: state.events.length ? [button({text: t('common.clearFilters'), onClick: () => go('events', {}, {replace: true})})] : []})];
    }
    const size = [25, 50, 100].includes(Number(params.size)) ? Number(params.size) : 50;
    const pages = Math.max(1, Math.ceil(events.length / size));
    const page = Math.min(Math.max(1, Number(params.page) || 1), pages);
    const shown = events.slice((page - 1) * size, page * size);
    const ascending = params.sort === 'asc';
    const toPage = target => { setParams({page: target === 1 ? '' : String(target)}); refresh(); $('#main').scrollIntoView({block: 'start'}); };
    const table = h('div', {class: 'table-wrap'}, h('table', {class: 'table table-events'},
      h('thead', {}, h('tr', {},
        h('th', {scope: 'col'}, t('events.col.line')),
        h('th', {scope: 'col', 'aria-sort': ascending ? 'ascending' : 'descending'},
          h('button', {type: 'button', class: 'sort-btn', onClick: () => { setParams({sort: ascending ? '' : 'asc', page: ''}); refresh(); }},
            t('events.col.time'), icon(ascending ? 'chevronUp' : 'chevronDown'))),
        [t('events.col.host'), t('events.col.account'), t('events.col.source'), t('events.col.result'), t('events.col.alerts')]
          .map(text => h('th', {scope: 'col'}, text)))),
      h('tbody', {}, shown.map(event => {
        const linked = index.linked.get(event.id) || [];
        return h('tr', {class: 'row-link', onClick: clicked => { if (!clicked.target.closest('a,button')) openEvent(event.id); }},
          h('td', {}, h('button', {type: 'button', class: 'line-btn', onClick: () => openEvent(event.id),
            'aria-label': t('events.openLine', {n: event.line_number})}, `#${event.line_number}`)),
          h('td', {class: 'mono nowrap'}, fmtTime(event.timestamp).replace(' UTC', '')),
          h('td', {}, event.host),
          h('td', {class: 'cell-wrap'}, event.user),
          h('td', {class: 'mono'}, event.source_ip),
          h('td', {}, badge('result', event.result)),
          h('td', {}, linked.length ? h('span', {class: 'tag tag-alert'}, fmtNum(linked.length)) : h('span', {class: 'muted'}, '—')));
      }))));
    return [table, h('div', {class: 'table-foot'},
      h('span', {}, t('events.range', {from: fmtNum((page - 1) * size + 1), to: fmtNum(Math.min(page * size, events.length)), total: fmtNum(events.length)})),
      h('div', {class: 'pager'},
        button({text: t('common.previous'), iconName: 'chevronLeft', variant: 'sm', disabled: page === 1, onClick: () => toPage(page - 1)}),
        h('span', {class: 'pager-text'}, t('events.page', {page: fmtNum(page), pages: fmtNum(pages)})),
        button({text: t('common.next'), iconName: 'chevronRight', variant: 'sm', disabled: page === pages, onClick: () => toPage(page + 1)})))];
  }

  /* ================================================================ datasets */
  function dropzone() {
    const zone = h('div', {class: 'dropzone', role: 'button', tabindex: '0', 'aria-label': t('datasets.dropAria'),
      onClick: pickFile, onKeydown: event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); pickFile(); } }},
    h('div', {class: 'dropzone-icon'}, icon('upload')),
    h('p', {class: 'dropzone-title'}, t('datasets.dropTitle')),
    h('p', {class: 'dropzone-text'}, t('datasets.dropText', {size: fmtBytes(state.limits.max_upload_bytes), lines: fmtNum(state.limits.max_lines)})),
    h('span', {class: 'btn btn-primary', 'aria-hidden': 'true'}, icon('file'), h('span', {}, t('datasets.choose'))));
    for (const type of ['dragenter', 'dragover']) zone.addEventListener(type, event => { event.preventDefault(); zone.classList.add('is-over'); });
    for (const type of ['dragleave', 'drop']) zone.addEventListener(type, () => zone.classList.remove('is-over'));
    return zone;
  }

  function windowsCard() {
    const command = 'py -m bluelens.windows_import --hours 168 --output .bluelens/windows-real.jsonl';
    const body = state.capabilities.windows_import
      ? h('div', {class: 'card-body stack'}, h('p', {}, t('windows.available')),
        button({text: t('windows.run'), iconName: 'windows', variant: 'primary', onClick: windowsImportDialog}),
        h('p', {class: 'field-hint'}, t('windows.adminHint')))
      : h('div', {class: 'card-body stack'}, h('p', {}, t('windows.manual')), codeBlock(command, {copyLabel: t('common.copy'), className: 'code-wrap'}),
        h('p', {class: 'field-hint'}, t('windows.manualHint')));
    return card({title: t('windows.title'), subtitle: t('windows.subtitle'), headIcon: 'windows', body});
  }

  function viewDatasets() {
    const activeId = state.dataset?.id;
    const samples = h('div', {class: 'samples'}, state.samples.map(sample => {
      const active = state.dataset && state.dataset.source === 'sample' && state.dataset.name === `${sample.id}.jsonl`;
      return h('article', {class: ['sample', active && 'is-active']},
        h('div', {class: 'sample-head'}, h('span', {class: 'sample-icon'}, icon(sample.id === 'suspicious' ? 'target' : sample.id === 'malformed' ? 'warning' : sample.id === 'boundary' ? 'clock' : sample.id === 'empty' ? 'file' : 'activity')),
          active ? badge('state', 'active', t('datasets.active')) : null),
        h('h3', {class: 'sample-title'}, t(`samples.${sample.id}.name`) === `samples.${sample.id}.name` ? sample.name : t(`samples.${sample.id}.name`)),
        h('p', {class: 'sample-text'}, t(`samples.${sample.id}.text`) === `samples.${sample.id}.text` ? sample.description : t(`samples.${sample.id}.text`)),
        button({text: active ? t('datasets.reload') : t('datasets.load'), iconName: active ? 'refresh' : 'play', variant: active ? 'ghost' : '', onClick: () => loadSample(sample.id)}));
    }));
    const library = state.datasets.length ? h('div', {class: 'table-wrap'}, h('table', {class: 'table table-library'},
      h('thead', {}, h('tr', {}, [t('datasets.col.name'), t('datasets.col.opened'), t('datasets.col.events'), t('datasets.col.rejected'),
        t('datasets.col.size'), 'SHA-256'].map(text => h('th', {scope: 'col'}, text)), h('th', {scope: 'col'}, h('span', {class: 'sr-only'}, t('datasets.col.actions'))))),
      h('tbody', {}, state.datasets.map(dataset => h('tr', {class: dataset.id === activeId ? 'is-current' : ''},
        h('td', {class: 'cell-main'}, h('span', {class: 'row-title-static'}, dataset.name),
          h('span', {class: 'row-sub'}, badge('source', dataset.source || 'upload', t(`datasets.source.${dataset.source || 'upload'}`)),
            dataset.id === activeId ? badge('state', 'active', t('datasets.active')) : null)),
        h('td', {class: 'nowrap', title: fmtTime(dataset.last_opened_at || dataset.created_at)}, fmtRelative(dataset.last_opened_at || dataset.created_at)),
        h('td', {class: 'num'}, fmtNum(dataset.event_count)),
        h('td', {class: ['num', dataset.error_count && 'text-warn']}, fmtNum(dataset.error_count)),
        h('td', {class: 'num nowrap'}, fmtBytes(dataset.size_bytes)),
        h('td', {}, h('button', {type: 'button', class: 'hash', title: t('datasets.copyHash'), onClick: () => copyText(dataset.id)},
          dataset.id.slice(0, 12), icon('copy'))),
        h('td', {class: 'cell-actions'},
          dataset.id === activeId ? null : button({text: t('datasets.open'), iconName: 'arrowRight', variant: 'sm', onClick: () => activateDataset(dataset.id)}),
          iconButton('trash', t('datasets.deleteNamed', {name: dataset.name}), () => deleteDataset(dataset), {class: 'icon-btn icon-btn-danger'})))))))
      : emptyState({iconName: 'datasets', title: t('datasets.emptyTitle'), text: t('datasets.emptyText')});
    return [pageHead({eyebrow: t('datasets.eyebrow'), title: t('datasets.title'), subtitle: t('datasets.subtitle'),
      actions: [button({text: t('actions.upload'), iconName: 'upload', variant: 'primary', onClick: pickFile})]}),
    h('div', {class: 'grid grid-main'},
      card({title: t('datasets.uploadTitle'), subtitle: t('datasets.uploadSub'), headIcon: 'upload', body: h('div', {class: 'card-body'}, dropzone())}),
      windowsCard()),
    card({title: t('datasets.samplesTitle'), subtitle: t('datasets.samplesSub'), headIcon: 'play', body: h('div', {class: 'card-body'}, samples)}),
    card({title: t('datasets.libraryTitle'), subtitle: state.workspace?.path ? t('datasets.librarySub', {path: state.workspace.path}) : t('datasets.librarySubShort'),
      headIcon: 'datasets', className: 'card-flush', body: library})];
  }

  /* ================================================================ rules */
  function viewRules() {
    const settings = {...state.defaults, ...state.settings};
    const inputs = {};
    const previewNodes = {};
    const status = h('p', {class: 'rules-status', 'aria-live': 'polite'});
    const form = h('form', {class: 'rules', novalidate: true});
    const values = () => Object.fromEntries(Object.entries(inputs).map(([key, input]) => [key, Number(input.value)]));
    const valid = () => Object.values(inputs).every(input => input.checkValidity() && Number.isInteger(Number(input.value)));
    const changed = () => Object.entries(values()).some(([key, value]) => value !== settings[key]);

    const runPreview = debounce(async () => {
      const token = ++ui.previewToken;
      if (!valid()) { status.textContent = t('rules.invalid'); return; }
      if (!changed()) {
        status.textContent = t('rules.current', {n: tn('count.alerts', state.alerts.length)});
        for (const node of Object.values(previewNodes)) node.replaceChildren();
        return;
      }
      try {
        const preview = await api('/api/settings/preview', {method: 'POST', json: values()});
        if (token !== ui.previewToken) return;
        status.textContent = t('rules.preview', {proposed: tn('count.alerts', preview.proposed_total), current: fmtNum(preview.current_total)});
        for (const [ruleId, node] of Object.entries(previewNodes)) {
          const before = preview.current[ruleId];
          const after = preview.proposed[ruleId];
          node.replaceChildren(after === before ? t('rules.same', {n: fmtNum(after)})
            : h('span', {class: after > before ? 'delta-up' : 'delta-down'}, t('rules.delta', {before: fmtNum(before), after: fmtNum(after)})));
        }
      } catch (error) {
        if (token === ui.previewToken) status.textContent = error.message;
      }
    }, 250);

    const cards = state.rules.map(rule => {
      const copy = ruleCopy(rule.id);
      const numberField = (key, limits, labelText, hintFn) => {
        const hint = h('span', {class: 'field-hint'});
        const input = h('input', {class: 'input', type: 'number', id: `setting-${key}`, name: key, min: limits[0], max: limits[1], step: 1,
          required: true, inputmode: 'numeric', value: settings[key]});
        const sync = () => { hint.textContent = hintFn(Number(input.value)); input.classList.toggle('is-changed', Number(input.value) !== settings[key]); runPreview(); };
        input.addEventListener('input', sync);
        inputs[key] = input;
        hint.textContent = hintFn(settings[key]);
        return h('label', {class: 'field', for: `setting-${key}`}, h('span', {class: 'field-label'}, labelText), input, hint);
      };
      const hits = state.alerts.filter(alert => alert.rule_id === rule.id).length;
      previewNodes[rule.id] = h('span', {class: 'rule-preview'});
      return h('section', {class: 'card rule'},
        h('div', {class: 'rule-head'},
          h('span', {class: 'rule-icon'}, icon(RULE_ICONS[rule.id] || 'target')),
          h('div', {class: 'rule-titles'}, h('h2', {class: 'rule-name'}, copy.name || rule.name), h('p', {class: 'rule-sub'}, copy.subtitle)),
          badge('sev', rule.severity)),
        h('p', {class: 'rule-text'}, copy.description || rule.description),
        h('div', {class: 'rule-meta'},
          h('a', {class: 'tag tag-link', href: rule.mitre.url, target: '_blank', rel: 'noopener noreferrer'}, `${rule.mitre.id} · ${rule.mitre.name}`, icon('external')),
          h('a', {class: 'tag', href: hashFor('investigations', {rule: rule.id})}, tn('count.alerts', hits)), previewNodes[rule.id]),
        h('div', {class: 'field-row'},
          numberField(rule.threshold_setting, rule.limits.threshold, copy.metric || t('rules.threshold'),
            value => t('rules.thresholdHint', {n: Number.isFinite(value) ? fmtNum(value) : '—', min: rule.defaults.threshold})),
          numberField(rule.window_setting, rule.limits.window_seconds, t('rules.window'),
            value => (Number.isFinite(value) && value > 0 ? `= ${fmtDuration(value)} · ` : '') + t('rules.windowHint', {d: fmtDuration(rule.defaults.window_seconds)}))));
    });
    form.append(h('div', {class: 'rules-grid'}, cards),
      h('div', {class: 'rules-bar'}, status, h('div', {class: 'rules-actions'},
        button({text: t('rules.defaults'), iconName: 'refresh', variant: 'ghost', onClick: () => {
          for (const [key, input] of Object.entries(inputs)) { input.value = state.defaults[key]; input.dispatchEvent(new Event('input')); }
        }}),
        button({text: t('rules.save'), iconName: 'check', variant: 'primary', type: 'submit'}))));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!valid()) { form.reportValidity(); status.textContent = t('rules.invalid'); return; }
      const result = await mutate(() => api('/api/settings', {method: 'PUT', json: values()}), t('toast.settings'));
      if (result) { applyState(result); render(); }
    });
    status.textContent = t('rules.current', {n: tn('count.alerts', state.alerts.length)});
    return [pageHead({eyebrow: t('rules.eyebrow'), title: t('rules.title'), subtitle: t('rules.subtitle')}),
      notice({tone: 'info', title: t('rules.noticeTitle'), text: t('rules.noticeText')}), form];
  }

  /* ================================================================ guide */
  function viewGuide() {
    const sample = '{"timestamp":"2026-10-20T09:15:00+05:00","host":"lab-auth-01","user":"student.alina","source_ip":"192.0.2.10","event_type":"authentication","result":"failure"}';
    const list = (key, ordered = false) => h(ordered ? 'ol' : 'ul', {class: 'prose-list'}, (raw(key) || []).map(item => h('li', {}, item)));
    const fields = raw('guide.fields') || [];
    return [pageHead({eyebrow: t('guide.eyebrow'), title: t('guide.title'), subtitle: t('guide.subtitle')}),
      h('div', {class: 'grid grid-guide'},
        h('div', {class: 'stack'},
          card({title: t('guide.workflowTitle'), headIcon: 'target', body: h('div', {class: 'card-body prose'}, list('guide.workflow', true))}),
          card({title: t('guide.patternsTitle'), headIcon: 'investigations', body: h('div', {class: 'card-body patterns'}, state.rules.map(rule => {
            const copy = ruleCopy(rule.id);
            return h('article', {class: 'pattern'},
              h('h3', {}, icon(RULE_ICONS[rule.id], 'icon pattern-icon'), copy.name),
              h('p', {}, copy.description),
              h('p', {class: 'pattern-label'}, t('drawer.malicious')), h('p', {}, copy.malicious),
              h('p', {class: 'pattern-label'}, t('drawer.benign')), h('ul', {class: 'prose-list'}, (copy.benign || []).map(item => h('li', {}, item))));
          }))}),
          card({title: t('guide.limitsTitle'), headIcon: 'info', body: h('div', {class: 'card-body prose'}, h('p', {}, t('guide.limitsText')), list('guide.limitsList'))})),
        h('div', {class: 'stack'},
          card({title: t('guide.formatTitle'), headIcon: 'file', body: h('div', {class: 'card-body prose'},
            h('p', {}, t('guide.formatText')), codeBlock(sample, {copyLabel: t('common.copy'), className: 'code-wrap'}),
            h('table', {class: 'table table-fields'}, h('thead', {}, h('tr', {}, h('th', {}, t('guide.field')), h('th', {}, t('guide.rule')))),
              h('tbody', {}, fields.map(([name, text]) => h('tr', {}, h('td', {class: 'mono'}, name), h('td', {}, text))))),
            h('p', {class: 'field-hint'}, t('guide.limitsHint', {size: fmtBytes(state.limits.max_upload_bytes), lines: fmtNum(state.limits.max_lines)})))}),
          card({title: t('guide.privacyTitle'), headIcon: 'lock', body: h('div', {class: 'card-body prose'}, list('guide.privacy'))}),
          card({title: t('guide.practiceTitle'), headIcon: 'play', body: h('div', {class: 'card-body prose'}, list('guide.practice')),
            footer: button({text: t('keys.title'), iconName: 'keyboard', variant: 'ghost', onClick: shortcutsDialog})})))];
  }

  /* ================================================================ drawer */
  function openAlert(id) {
    ui.lastFocus = document.activeElement;
    const current = route();
    go(current.view, {...withoutDrawer(current.params), alert: id});
  }
  function openEvent(id, from) {
    if (!from) ui.lastFocus = document.activeElement;
    const current = route();
    go(current.view, {...withoutDrawer(current.params), event: id, from}, {replace: Boolean(from)});
  }
  function closeDrawer() {
    const current = route();
    if (!current.params.alert && !current.params.event) return;
    if (history.state?.drawer) history.back();
    else go(current.view, withoutDrawer(current.params), {replace: true});
  }
  function alertQueue() {
    const current = route();
    return current.view === 'investigations' ? filterAlerts(current.params) : sortAlerts(state.alerts, 'priority');
  }
  function stepAlert(offset) {
    const current = route();
    const queue = alertQueue();
    const at = queue.findIndex(alert => alert.id === current.params.alert);
    const next = queue[at + offset];
    if (at >= 0 && next) go(current.view, {...current.params, alert: next.id}, {replace: true});
  }

  let drawerKeydown = null;
  function drawerKey(current) {
    return [current.params.alert || '', current.params.event || '', current.params.from || ''].join('|');
  }
  function renderDrawer(current) {
    const rootEl = $('#drawer-root');
    if (drawerKeydown) { document.removeEventListener('keydown', drawerKeydown, true); drawerKeydown = null; }
    const alert = current.params.alert ? index.alerts.get(current.params.alert) : null;
    const eventId = current.params.event ? Number(current.params.event) : null;
    const event = eventId !== null ? index.events.get(eventId) : null;
    const hadDrawer = Boolean(rootEl.firstChild);
    const target = alert ? `alert:${alert.id}` : event ? `event:${event.id}` : null;
    const sameTarget = hadDrawer && target === ui.drawerTarget;
    const scroll = sameTarget ? $('.drawer-body', rootEl)?.scrollTop || 0 : 0;
    ui.drawerTarget = target;
    if (!target) {
      rootEl.replaceChildren();
      lockScroll();
      if (hadDrawer && ui.lastFocus?.isConnected) ui.lastFocus.focus({preventScroll: true});
      return;
    }
    const panel = h('section', {class: ['drawer', hadDrawer && 'no-anim'], role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'drawer-title'});
    append(panel, alert ? alertDrawer(alert) : eventDrawer(event, current.params.from));
    rootEl.replaceChildren(h('div', {class: ['drawer-backdrop', hadDrawer && 'no-anim'], onClick: closeDrawer}), panel);
    lockScroll();
    drawerKeydown = keyEvent => {
      if (!layers.length && keyEvent.key === 'Tab') trapFocus(panel, keyEvent);
    };
    document.addEventListener('keydown', drawerKeydown, true);
    const body = $('.drawer-body', panel);
    if (body) body.scrollTop = scroll;
    if (!sameTarget || !panel.contains(document.activeElement)) $('#drawer-focus', panel)?.focus({preventScroll: true});
  }

  function drawerHead({eyebrow, title, badges, nav, back}) {
    return h('header', {class: 'drawer-head'},
      h('div', {class: 'drawer-bar'},
        back || h('p', {class: 'eyebrow'}, eyebrow),
        h('div', {class: 'drawer-tools'}, nav, iconButton('close', t('common.close'), closeDrawer, {id: 'drawer-focus'}))),
      h('h2', {class: 'drawer-title', id: 'drawer-title'}, title),
      h('div', {class: 'drawer-badges'}, badges));
  }

  function alertDrawer(alert) {
    const queue = alertQueue();
    const at = queue.findIndex(item => item.id === alert.id);
    const copy = ruleCopy(alert.rule_id);
    const evidence = alert.evidence_ids.map(id => index.events.get(id)).filter(Boolean).sort(chronological);
    const witnessIds = new Set(alert.witness_ids || []);
    const witness = evidence.filter(item => witnessIds.has(item.id));
    const saved = record(alert.id);
    const draft = ui.drafts[alert.id] || (ui.drafts[alert.id] = {status: saved.status || 'open', notes: saved.notes || ''});
    const isDirty = () => draft.notes !== (saved.notes || '') || draft.status !== (saved.status || 'open');
    const nav = at >= 0 && queue.length > 1 ? h('div', {class: 'drawer-nav'},
      iconButton('chevronLeft', `${t('drawer.previous')} (k)`, () => stepAlert(-1), {disabled: at === 0}),
      h('span', {class: 'drawer-count'}, `${fmtNum(at + 1)} / ${fmtNum(queue.length)}`),
      iconButton('chevronRight', `${t('drawer.next')} (j)`, () => stepAlert(1), {disabled: at === queue.length - 1})) : null;

    const pivot = (text, params) => h('a', {class: 'pivot', href: hashFor('events', params), title: text, 'aria-label': text}, icon('pivot'));
    const witnessFailures = witness.filter(item => item.result === 'failure');
    const witnessCount = alert.rule_id === 'password_spray' ? new Set(witnessFailures.map(item => item.user)).size : witnessFailures.length;

    const saveLabel = h('span', {class: 'save-state', 'aria-live': 'polite'});
    const refreshLabel = () => {
      saveLabel.className = `save-state ${isDirty() ? 'is-dirty' : ''}`;
      saveLabel.textContent = isDirty() ? t('drawer.unsaved') : saved.updated_at ? t('drawer.savedAgo', {when: fmtRelative(saved.updated_at)}) : t('drawer.notSaved');
      if (saveButton) saveButton.disabled = !isDirty(); // Nothing to save: no empty history entries.
    };
    const counter = h('span', {class: 'field-hint notes-count'});
    const notes = h('textarea', {class: 'input textarea', id: 'notes', rows: 7, maxlength: state.limits.max_notes, value: draft.notes,
      placeholder: t('drawer.notesPlaceholder'), spellcheck: 'true'});
    const syncNotes = () => {
      draft.notes = notes.value;
      counter.textContent = t('drawer.chars', {n: fmtNum(notes.value.length), max: fmtNum(state.limits.max_notes)});
      refreshLabel();
    };
    notes.addEventListener('input', syncNotes);
    const statusGroup = h('div', {class: 'segmented', role: 'radiogroup', 'aria-label': t('drawer.status')},
      STATUSES.map(status => h('label', {class: `segmented-option status-${status}`},
        h('input', {type: 'radio', name: 'case-status', value: status, checked: draft.status === status,
          onChange: () => { draft.status = status; refreshLabel(); }}),
        h('span', {}, label('status', status)))));
    let saveButton = null;
    const save = async () => {
      if (!isDirty() || saveButton.disabled) return;
      saveButton.disabled = true;
      saveLabel.textContent = t('drawer.saving');
      try {
        const result = await api(`/api/investigations/${encodeURIComponent(alert.id)}`, {method: 'PUT', json: {status: draft.status, notes: draft.notes}});
        state.investigations[alert.id] = result;
        delete ui.drafts[alert.id];
        toast(t('toast.saved'), 'success');
        invalidate();
        render();
      } catch (error) {
        saveButton.disabled = false;
        saveLabel.className = 'save-state is-error';
        saveLabel.textContent = t('drawer.saveFailed');
        toast(error.message, 'error');
      }
    };
    saveButton = button({text: t('drawer.save'), iconName: 'check', variant: 'primary', onClick: save, title: 'Ctrl + Enter'});
    notes.addEventListener('keydown', keyEvent => {
      if ((keyEvent.ctrlKey || keyEvent.metaKey) && (keyEvent.key === 'Enter' || keyEvent.key.toLowerCase() === 's')) { keyEvent.preventDefault(); save(); }
    });
    const insertTemplate = () => {
      const template = t('drawer.template');
      notes.value = notes.value.trim() ? `${notes.value.replace(/\s+$/, '')}\n\n${template}` : template;
      syncNotes();
      notes.focus();
    };
    syncNotes();

    const caseHistory = saved.history || [];
    const sections = [
      h('div', {class: 'suspicion'}, icon('warning', 'icon'), h('p', {}, t('drawer.suspicion'))),
      h('p', {class: 'drawer-lead'}, explanation(alert)),
      facts([
        {label: t('drawer.sourceIp'), value: alert.source_ip, mono: true, action: pivot(t('drawer.pivotIp'), {ip: alert.source_ip})},
        {label: tn('drawer.accounts', alert.users.length), value: alert.users.join(', '),
          action: alert.users.length === 1 ? pivot(t('drawer.pivotUser'), {user: alert.users[0]}) : null},
        {label: tn('drawer.hosts', (alert.hosts || []).length), value: (alert.hosts || []).join(', ') || '—'},
        {label: t('drawer.duration'), value: fmtDuration(alert.duration_seconds)},
        {label: t('drawer.start'), value: fmtTime(alert.start), mono: true},
        {label: t('drawer.end'), value: fmtTime(alert.end), mono: true},
        {label: t('drawer.evidence'), value: t('drawer.evidenceValue', {n: fmtNum(evidence.length), f: fmtNum(alert.failure_count ?? 0), s: fmtNum(alert.success_count ?? 0)}),
          action: pivot(t('drawer.pivotEvidence'), {of: alert.id, sort: 'asc'})},
        {label: t('drawer.logic'), value: t('drawer.logicValue', {threshold: fmtNum(alert.threshold), metric: copy.metric || '', window: fmtDuration(alert.window_seconds)})},
      ]),
      witness.length ? h('div', {class: 'witness'},
        h('div', {class: 'witness-head'}, icon('target', 'icon'), h('strong', {}, t('drawer.witnessTitle')),
          h('span', {class: 'tag'}, t('drawer.peak', {n: fmtNum(alert.peak_count)}))),
        h('p', {}, t(`drawer.witness.${alert.rule_id}`, {n: fmtNum(witnessCount), threshold: fmtNum(alert.threshold), window: fmtDuration(alert.window_seconds)})),
        h('p', {class: 'mono small'}, `${fmtTime(witness[0].timestamp)} → ${fmtTime(witness.at(-1).timestamp)}`),
        h('p', {class: 'field-hint'}, t('drawer.witnessNote'))) : null,
      h('section', {class: 'drawer-section'},
        h('h3', {class: 'drawer-h'}, t('drawer.timeline'), h('span', {class: 'count'}, fmtNum(evidence.length))),
        h('ol', {class: 'timeline'}, evidence.map(item => h('li', {class: ['tl', `tl-${item.result}`, witnessIds.has(item.id) && 'is-witness']},
          h('span', {class: 'tl-dot', 'aria-hidden': 'true'}),
          h('div', {class: 'tl-body'},
            h('div', {class: 'tl-top'}, h('span', {class: 'mono tl-time'}, fmtTime(item.timestamp)),
              h('button', {type: 'button', class: 'line-btn', onClick: () => openEvent(item.id, alert.id), 'aria-label': t('events.openLine', {n: item.line_number})},
                t('drawer.line', {n: item.line_number}))),
            h('div', {class: 'tl-meta'}, badge('result', item.result), h('span', {class: 'tl-user'}, item.user), h('span', {class: 'muted'}, item.host),
              witnessIds.has(item.id) ? h('span', {class: 'tag tag-witness'}, t('drawer.inWindow')) : null)))))),
      h('section', {class: 'drawer-section'},
        h('h3', {class: 'drawer-h'}, t('drawer.hypotheses')),
        h('div', {class: 'hypotheses'},
          h('div', {class: 'hypothesis hypothesis-bad'}, h('p', {class: 'hypothesis-label'}, t('drawer.malicious')), h('p', {}, copy.malicious)),
          h('div', {class: 'hypothesis hypothesis-good'}, h('p', {class: 'hypothesis-label'}, t('drawer.benign')),
            h('ul', {class: 'prose-list'}, (copy.benign || []).map(item => h('li', {}, item)))))),
      h('section', {class: 'drawer-section assessment'},
        h('h3', {class: 'drawer-h'}, t('drawer.assessment')),
        h('div', {class: 'field'}, h('span', {class: 'field-label', id: 'status-label'}, t('drawer.status')), statusGroup),
        h('div', {class: 'field'},
          h('div', {class: 'field-label-row'}, h('label', {class: 'field-label', for: 'notes'}, t('drawer.notes')),
            button({text: t('drawer.insertTemplate'), iconName: 'template', variant: 'ghost sm', onClick: insertTemplate})),
          notes, counter),
        h('div', {class: 'save-row'}, saveLabel, saveButton)),
      caseHistory.length ? h('section', {class: 'drawer-section'},
        h('h3', {class: 'drawer-h'}, icon('history', 'icon'), t('drawer.history'), h('span', {class: 'count'}, fmtNum(caseHistory.length))),
        h('ol', {class: 'history'}, caseHistory.map(item => h('li', {class: 'history-item'},
          h('div', {class: 'history-top'}, badge('status', item.status),
            h('time', {class: 'small', datetime: item.saved_at, title: fmtTime(item.saved_at)}, fmtRelative(item.saved_at)),
            h('span', {class: 'muted small'}, t('drawer.historyChars', {n: fmtNum(item.notes_length)}))),
          item.notes_preview ? h('p', {class: 'history-preview'}, item.notes_preview + (item.notes_length > item.notes_preview.length ? '…' : '')) : null)))) : null,
      h('section', {class: 'drawer-section'},
        h('h3', {class: 'drawer-h'}, t('drawer.nextSteps')),
        h('ol', {class: 'prose-list'}, [...(copy.next_steps || []), ...(guidance().next_steps || [])].map(item => h('li', {}, item)))),
    ];
    const mitre = /^https:\/\/attack\.mitre\.org\/techniques\/[A-Za-z0-9/.-]+\/?$/.test(alert.mitre?.url || '')
      ? h('a', {class: 'tag tag-link', href: alert.mitre.url, target: '_blank', rel: 'noopener noreferrer'}, `${alert.mitre.id} · ${alert.mitre.name}`, icon('external')) : null;
    return [
      drawerHead({eyebrow: t('drawer.eyebrow'), title: ruleName(alert.rule_id), nav,
        badges: [badge('sev', alert.severity), badge('status', statusOf(alert.id)), mitre]}),
      h('div', {class: 'drawer-body'}, sections),
      h('footer', {class: 'drawer-foot'},
        h('span', {class: 'muted small'}, t('drawer.footNote')),
        linkButton({text: t('drawer.export'), iconName: 'download', href: `/api/reports/${encodeURIComponent(alert.id)}?lang=${ui.lang}`,
          download: `bluelens-report-${alert.id}.html`})),
    ];
  }

  function windowsContext(meta) {
    const logon = raw(`windows.logonTypes.${meta.logon_type}`);
    const code = value => (value ? String(value).toLowerCase() : '');
    const reason = value => raw(`windows.status.${code(value)}`);
    return h('section', {class: 'drawer-section'},
      h('h3', {class: 'drawer-h'}, icon('windows', 'icon'), t('windows.context')),
      facts([
        {label: t('windows.eventId'), value: `${meta.event_id} · ${t(`windows.event${meta.event_id}`)}`},
        {label: t('windows.logonType'), value: `${meta.logon_type}${logon ? ` · ${logon}` : ''}`},
        {label: t('windows.recordId'), value: String(meta.record_id), mono: true},
        {label: t('windows.channel'), value: `${meta.channel} · ${meta.provider}`},
        meta.status && meta.status !== '0x0' ? {label: t('windows.statusCode'), value: `${meta.status}${reason(meta.status) ? ` · ${reason(meta.status)}` : ''}`, wide: true} : null,
        meta.sub_status && meta.sub_status !== '0x0' ? {label: t('windows.subStatus'), value: `${meta.sub_status}${reason(meta.sub_status) ? ` · ${reason(meta.sub_status)}` : ''}`, wide: true} : null,
        meta.timestamp_original ? {label: t('windows.originalTime'), value: meta.timestamp_original, mono: true, wide: true} : null,
      ]),
      meta.xml ? h('details', {class: 'details'}, h('summary', {}, t('windows.xml')), codeBlock(meta.xml, {copyLabel: t('common.copy'), className: 'code-scroll'})) : null);
  }

  function eventDrawer(event, fromAlert) {
    const related = (index.linked.get(event.id) || []).map(id => index.alerts.get(id)).filter(Boolean);
    const back = fromAlert && index.alerts.has(fromAlert)
      ? h('button', {type: 'button', class: 'back-btn', onClick: () => { const current = route(); go(current.view, {...withoutDrawer(current.params), alert: fromAlert}, {replace: true}); }},
        icon('arrowLeft'), t('drawer.back')) : null;
    const original = event.raw?.timestamp && event.raw.timestamp !== event.timestamp ? event.raw.timestamp : null;
    const meta = event.raw?.windows_event && typeof event.raw.windows_event === 'object' ? event.raw.windows_event : null;
    const pivot = (text, params) => h('a', {class: 'pivot', href: hashFor('events', params), title: text, 'aria-label': text}, icon('pivot'));
    return [
      drawerHead({eyebrow: t('drawer.eventEyebrow'), back, title: t('drawer.eventTitle', {n: event.line_number}),
        badges: [badge('result', event.result), related.length ? h('span', {class: 'tag tag-alert'}, tn('count.alerts', related.length)) : null]}),
      h('div', {class: 'drawer-body'},
        facts([
          {label: t('drawer.timestamp'), value: fmtTime(event.timestamp), mono: true},
          original ? {label: t('drawer.originalTimestamp'), value: original, mono: true} : null,
          {label: t('events.col.account'), value: event.user, action: pivot(t('drawer.pivotUser'), {user: event.user})},
          {label: t('drawer.sourceIp'), value: event.source_ip, mono: true, action: pivot(t('drawer.pivotIp'), {ip: event.source_ip})},
          {label: t('events.col.host'), value: event.host, action: pivot(t('drawer.pivotHost'), {host: event.host})},
          {label: t('drawer.eventType'), value: event.event_type},
        ]),
        meta ? windowsContext(meta) : null,
        h('section', {class: 'drawer-section'},
          h('h3', {class: 'drawer-h'}, t('drawer.original'), h('span', {class: 'tag'}, t('drawer.exact'))),
          codeBlock(typeof event.raw_line === 'string' ? event.raw_line : JSON.stringify(event.raw), {copyLabel: t('common.copy'), className: 'code-wrap'}),
          h('details', {class: 'details'}, h('summary', {}, t('drawer.parsed')), jsonView(event.raw))),
        h('section', {class: 'drawer-section'},
          h('h3', {class: 'drawer-h'}, t('drawer.related'), h('span', {class: 'count'}, fmtNum(related.length))),
          related.length ? h('ul', {class: 'related'}, related.map(alert => h('li', {},
            h('button', {type: 'button', class: 'related-btn', onClick: () => { const current = route(); go(current.view, {...withoutDrawer(current.params), alert: alert.id}, {replace: true}); }},
              badge('sev', alert.severity), h('span', {class: 'related-name'}, ruleName(alert.rule_id)), h('span', {class: 'mono muted'}, alert.source_ip), icon('chevronRight')))))
            : h('p', {class: 'muted'}, t('drawer.noRelated')))),
      h('footer', {class: 'drawer-foot'}, h('span', {class: 'muted small'}, t('drawer.safeText')),
        button({text: t('common.close'), onClick: closeDrawer})),
    ];
  }

  /* ================================================================ render */
  function renderView(current) {
    for (const observer of ui.observers) observer.disconnect();
    ui.observers = [];
    const views = {overview: viewOverview, investigations: viewInvestigations, events: viewEvents, datasets: viewDatasets, rules: viewRules, guide: viewGuide};
    const main = $('#main');
    main.replaceChildren(h('div', {class: `page page-${current.view}`}, views[current.view](current)));
    ui.renderedView = viewKey(current);
  }
  function render({focus = false} = {}) {
    const current = route();
    renderChrome(current);
    const key = viewKey(current);
    const changed = key !== ui.renderedView;
    if (changed) {
      // Rebuilding the same page (new data, filters, language) keeps the scroll position.
      const sameView = ui.renderedName === current.view;
      renderView(current);
      ui.renderedName = current.view;
      if (!sameView) {
        $('#main > .page')?.classList.add('page-enter');
        window.scrollTo({top: 0});
      }
      if (!sameView && focus) $('#main .page-title')?.focus({preventScroll: true});
    }
    const drawer = drawerKey(current);
    if (changed || drawer !== ui.renderedDrawer) {
      renderDrawer(current);
      ui.renderedDrawer = drawer;
    }
  }

  /* ================================================================ global events */
  function isTyping(target) {
    return target instanceof HTMLElement && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));
  }
  let pendingGo = 0;
  const GO_KEYS = {o: 'overview', i: 'investigations', e: 'events', d: 'datasets', r: 'rules', h: 'guide'};

  document.addEventListener('keydown', event => {
    if (event.key === 'Escape') {
      if (layers.length) { event.preventDefault(); layers.at(-1).close(false); return; }
      if ($('#drawer-root').firstChild) { event.preventDefault(); closeDrawer(); return; }
    }
    if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || isTyping(event.target) || layers.length) return;
    if (pendingGo && Date.now() - pendingGo < 1200 && GO_KEYS[event.key]) {
      pendingGo = 0;
      event.preventDefault();
      go(GO_KEYS[event.key], {}, {focus: true});
      return;
    }
    pendingGo = 0;
    const drawerAlert = route().params.alert;
    switch (event.key) {
      case '/': {
        const search = $('#main [data-search]');
        if (search && !$('#drawer-root').firstChild) { event.preventDefault(); search.focus(); search.select(); }
        break;
      }
      case '?': event.preventDefault(); shortcutsDialog(); break;
      case 'g': pendingGo = Date.now(); break;
      case 'j': if (drawerAlert) { event.preventDefault(); stepAlert(1); } break;
      case 'k': if (drawerAlert) { event.preventDefault(); stepAlert(-1); } break;
      case 'u': if (!$('#drawer-root').firstChild) { event.preventDefault(); pickFile(); } break;
      case 't': event.preventDefault(); toggleTheme(); break;
      default: break;
    }
  });

  // Link clicks fire popstate and hashchange; render() skips whatever is already current.
  window.addEventListener('popstate', () => render({focus: true}));
  window.addEventListener('hashchange', () => render({focus: true}));
  $('.skip-link').addEventListener('click', event => {
    event.preventDefault(); // Keep the route; just move focus past the navigation.
    $('#main').focus();
  });
  window.addEventListener('beforeunload', event => {
    if (dirtyDrafts().length) { event.preventDefault(); event.returnValue = ''; }
  });

  $('#file-input').addEventListener('change', event => {
    const [file] = event.target.files;
    event.target.value = '';
    uploadFile(file);
  });

  // Drop a file anywhere in the window to analyze it.
  let dragDepth = 0;
  const veil = $('#dropveil');
  const hasFiles = event => [...(event.dataTransfer?.types || [])].includes('Files');
  window.addEventListener('dragenter', event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth += 1;
    veil.replaceChildren(h('div', {class: 'dropveil-box'}, icon('upload'), h('p', {}, t('datasets.dropAnywhere'))));
    veil.hidden = false;
  });
  window.addEventListener('dragover', event => { if (hasFiles(event)) event.preventDefault(); });
  window.addEventListener('dragleave', () => { dragDepth = Math.max(0, dragDepth - 1); if (!dragDepth) veil.hidden = true; });
  window.addEventListener('drop', event => {
    if (!hasFiles(event)) return;
    event.preventDefault();
    dragDepth = 0;
    veil.hidden = true;
    uploadFile(event.dataTransfer.files[0]);
  });

  /* ================================================================ start */
  async function start() {
    applyTheme(ui.theme);
    try {
      applyState(await api('/api/state'));
      render();
    } catch (error) {
      renderChrome(route());
      $('#main').replaceChildren(h('div', {class: 'page'}, emptyState({iconName: 'warning', title: t('error.startTitle'),
        text: `${error.message} ${t('error.startText')}`, actions: [button({text: t('common.retry'), iconName: 'refresh', variant: 'primary', onClick: start})]})));
    }
  }
  start();
})();
