// Nine to Thief extension settings (chrome.storage.sync, key "ntt"). Shared by the content script, the popup/options
// page and the service worker. Only these preferences are stored; nothing about the pages you visit.
globalThis.NTT_SETTINGS = (() => {
  const DEFAULTS = { sites: {}, auto: false, delay: 1500, size: 'small', sound: true, enabled: true };
  const KEY = 'ntt';
  const merge = v => Object.assign({}, DEFAULTS, v || {}, { sites: Object.assign({}, (v && v.sites) || {}) });
  function load() {
    return new Promise(res => { try { chrome.storage.sync.get(KEY, r => res(merge(r && r[KEY]))); } catch (e) { res(merge()); } });
  }
  function save(v) { return new Promise(res => { try { chrome.storage.sync.set({ [KEY]: merge(v) }, res); } catch (e) { res(); } }); }
  function onChange(cb) { try { chrome.storage.onChanged.addListener((ch, area) => { if (area === 'sync' && ch[KEY]) cb(merge(ch[KEY].newValue)); }); } catch (e) { } }
  const siteOn = (v, id) => v.enabled && v.sites[id] !== false;
  return { DEFAULTS, load, save, onChange, siteOn };
})();
