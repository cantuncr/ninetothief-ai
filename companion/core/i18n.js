// Tiny i18n: one JSON file per language in ../locales (en.json is the fallback). To add a language, drop in xx.json.
'use strict';
const fs = require('fs'), path = require('path');
const DIR = path.join(__dirname, '..', 'locales');
const cache = {};
function languages() { return fs.readdirSync(DIR).filter(f => /^[a-zA-Z-]+\.json$/.test(f)).map(f => f.replace(/\.json$/, '')); }
function dict(lang) { if (!cache[lang]) { try { cache[lang] = JSON.parse(fs.readFileSync(path.join(DIR, lang + '.json'), 'utf8')); } catch (e) { cache[lang] = {}; } } return cache[lang]; }
function pick(pref, systemLocale) {
  const langs = languages(), want = pref && pref !== 'auto' ? pref : (systemLocale || 'en');
  return langs.includes(want) ? want : langs.includes(want.split('-')[0]) ? want.split('-')[0] : 'en';
}
function make(lang) {
  const d = dict(lang), en = dict('en');
  const t = (k, vars) => String(d[k] != null ? d[k] : en[k] != null ? en[k] : k).replace(/\{(\w+)\}/g, (m, v) => vars && vars[v] != null ? vars[v] : m);
  t.lang = lang; t.all = () => Object.assign({}, en, d);
  return t;
}
module.exports = { languages, pick, make };
