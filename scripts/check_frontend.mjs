#!/usr/bin/env node
// Static checks for the browser interface; no dependencies, no browser.
//
//   node scripts/check_frontend.mjs
//
// 1. Every static script compiles as a classic script (what the page loads).
// 2. Every interface text key used by app.js exists in English and Russian.
// 3. Both languages have the same keys, kinds of value and {placeholders}.
// 4. No script uses an HTML-parsing or code-evaluating API.
import {readFileSync} from 'node:fs';
import {dirname, join} from 'node:path';
import {fileURLToPath} from 'node:url';
import vm from 'node:vm';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const staticDir = join(root, 'bluelens', 'static');
const scripts = ['i18n.js', 'app.js'];
const failures = [];
const fail = message => failures.push(message);

// ------------------------------------------------------------------ 1. syntax
const sources = {};
for (const name of scripts) {
  sources[name] = readFileSync(join(staticDir, name), 'utf8');
  try {
    new vm.Script(sources[name], {filename: name});
  } catch (error) {
    fail(`${name}: ${error.message}`);
  }
}

// ------------------------------------------------------------------ 2. strings
const sandbox = {
  window: {matchMedia: () => ({matches: false}), localStorage: {getItem: () => null}},
  navigator: {languages: ['en-GB'], language: 'en-GB'},
  document: {documentElement: {dataset: {}}},
};
vm.runInNewContext(sources['i18n.js'], sandbox, {filename: 'i18n.js'});
const strings = sandbox.window.BLUELENS_STRINGS;
if (!strings?.en || !strings?.ru) fail('i18n.js did not define BLUELENS_STRINGS.en and .ru');

const PLURALS = {en: ['one', 'other'], ru: ['one', 'few', 'many', 'other']};
const lookup = (lang, key) => key.split('.').reduce((node, part) => (node == null ? undefined : node[part]), strings[lang]);
const isPlural = value => value && typeof value === 'object' && !Array.isArray(value) && typeof value.other === 'string';
const kind = value => (typeof value === 'string' ? 'string' : Array.isArray(value) ? 'array' : isPlural(value) ? 'plural' : typeof value);

const app = sources['app.js'];
const topLevel = new Set(Object.keys(strings.en));
const used = new Set();
for (const [, key] of app.matchAll(/'([a-z][A-Za-z]*(?:\.[A-Za-z0-9_]+)+)'/g)) {
  if (topLevel.has(key.split('.')[0])) used.add(key);
}
// Keys built at run time from known values.
const families = {
  'nav.%': ['overview', 'investigations', 'events', 'datasets', 'rules', 'guide'],
  'nav.short.%': ['overview', 'investigations', 'events', 'datasets', 'rules', 'guide'],
  'sev.%': ['high', 'medium'],
  'status.%': ['open', 'investigating', 'closed'],
  'result.%': ['success', 'failure'],
  'alerts.sort.%': ['priority', 'newest', 'oldest', 'evidence'],
  'datasets.source.%': ['upload', 'sample', 'windows'],
  'drawer.witness.%': ['brute_force', 'password_spray', 'success_after_failures'],
  'samples.%.name': ['suspicious', 'normal', 'boundary', 'malformed', 'empty'],
  'samples.%.text': ['suspicious', 'normal', 'boundary', 'malformed', 'empty'],
  'start.step%': ['1', '2', '3', '4'],
  'windows.event%': ['4624', '4625'],
  'windows.logonTypes.%': ['3', '10'],
};
for (const [pattern, values] of Object.entries(families)) {
  for (const value of values) used.add(pattern.replace('%', value));
}
for (const key of [...used].sort()) {
  for (const lang of ['en', 'ru']) {
    if (lookup(lang, key) === undefined) fail(`missing ${lang} text: ${key}`);
  }
}
// Keys read through tn() must be plural forms.
for (const [, key] of app.matchAll(/\btn\('([^']+)'/g)) {
  for (const lang of ['en', 'ru']) {
    if (!isPlural(lookup(lang, key))) fail(`${lang} ${key} is used as a plural but is not one`);
  }
}

// ------------------------------------------------------------------ 3. parity
const placeholders = text => [...text.matchAll(/\{(\w+)\}/g)].map(match => match[1]).sort().join(',');
function compare(en, ru, path) {
  if (kind(en) !== kind(ru)) return fail(`${path}: ${kind(en)} in en but ${kind(ru)} in ru`);
  if (kind(en) === 'string') {
    if (placeholders(en) !== placeholders(ru)) fail(`${path}: placeholders differ ({${placeholders(en)}} vs {${placeholders(ru)}})`);
  } else if (kind(en) === 'plural') {
    for (const [lang, value] of [['en', en], ['ru', ru]]) {
      for (const form of PLURALS[lang]) if (typeof value[form] !== 'string') fail(`${path}: ${lang} plural lacks "${form}"`);
    }
    const expected = placeholders(en.other);
    for (const value of [...Object.values(en), ...Object.values(ru)]) {
      if (placeholders(value) !== expected) fail(`${path}: plural forms use different placeholders`);
    }
  } else if (kind(en) === 'array') {
    if (en.length !== ru.length) fail(`${path}: ${en.length} items in en but ${ru.length} in ru`);
    en.forEach((item, i) => compare(item, ru[i], `${path}[${i}]`));
  } else if (kind(en) === 'object') {
    for (const key of new Set([...Object.keys(en), ...Object.keys(ru)])) {
      if (!(key in en)) fail(`${path}.${key}: only in ru`);
      else if (!(key in ru)) fail(`${path}.${key}: only in en`);
      else compare(en[key], ru[key], `${path}.${key}`);
    }
  }
  return undefined;
}
compare(strings.en, strings.ru, 'strings');

// ------------------------------------------------------------------ 4. safety
const forbidden = [
  [/\.innerHTML\b/, 'innerHTML'], [/\.outerHTML\b/, 'outerHTML'], [/insertAdjacentHTML/, 'insertAdjacentHTML'],
  [/document\.write/, 'document.write'], [/\beval\s*\(/, 'eval'], [/new\s+Function\b/, 'new Function'],
  [/setAttribute\(\s*['"]style['"]/, 'style attribute (CSP forbids inline styles)'],
  [/createContextualFragment|DOMParser/, 'HTML parsing'], [/setTimeout\(\s*['"`]/, 'string timer'],
];
for (const name of scripts) {
  for (const [pattern, label] of forbidden) {
    if (pattern.test(sources[name])) fail(`${name}: uses ${label}`);
  }
}

if (failures.length) {
  console.error(`Frontend check failed (${failures.length}):\n  ${failures.join('\n  ')}`);
  process.exit(1);
}
console.log(`Frontend check passed: ${scripts.length} scripts compile, ${used.size} text keys present in en and ru, no unsafe APIs.`);
