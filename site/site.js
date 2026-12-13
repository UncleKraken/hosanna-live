// Hosanna Live website: language switch (English / Shqip) and download links
// for the newest release. Works without JavaScript too: then English shows and
// the buttons open the Releases page.
(function () {
  'use strict';

  var REPO = 'UncleKraken/hosanna-live';
  var RELEASES = 'https://github.com/' + REPO + '/releases/latest';
  var root = document.documentElement;

  // ---- Language
  function pickLang() {
    var q = new URLSearchParams(location.search).get('lang');
    if (q === 'en' || q === 'sq') return q;
    try {
      var saved = localStorage.getItem('hl-lang');
      if (saved === 'en' || saved === 'sq') return saved;
    } catch (e) { /* private mode */ }
    var langs = navigator.languages || [navigator.language || 'en'];
    for (var i = 0; i < langs.length; i++) if (/^sq\b/i.test(langs[i])) return 'sq';
    return 'en';
  }

  function setLang(lang) {
    root.setAttribute('data-lang', lang);
    root.setAttribute('lang', lang);
    var title = document.querySelector('meta[name="title-' + lang + '"]');
    if (title) document.title = title.content;
    document.querySelectorAll('.lang button').forEach(function (b) {
      b.setAttribute('aria-pressed', String(b.dataset.lang === lang));
    });
    try { localStorage.setItem('hl-lang', lang); } catch (e) { /* private mode */ }
  }

  setLang(pickLang());
  document.addEventListener('click', function (e) {
    var b = e.target.closest && e.target.closest('.lang button');
    if (b) setLang(b.dataset.lang);
  });

  // ---- Downloads
  var dl = document.querySelectorAll('[data-download]');
  if (!dl.length) return;

  var os = /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? 'mac'
    : /Win/.test(navigator.platform || navigator.userAgent) ? 'win' : '';
  if (os) {
    var mine = document.querySelector('.dl[data-os="' + os + '"]');
    if (mine) mine.classList.add('mine');
    var hero = document.querySelector('[data-hero-os]');
    if (hero) {
      hero.dataset.download = os === 'mac' ? 'mac' : 'setup';
      hero.querySelectorAll('[data-os-label]').forEach(function (el) {
        el.hidden = el.dataset.osLabel !== os;
      });
    }
  }

  var patterns = {
    setup: /^Hosanna-Live-Setup-.*\.exe$/,
    portable: /^Hosanna-Live-Portable-.*\.exe$/,
    mac: /-mac\.dmg$/,
  };

  function mb(bytes) { return Math.round(bytes / 1048576) + ' MB'; }

  fetch('https://api.github.com/repos/' + REPO + '/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
    .then(function (r) { if (!r.ok) throw new Error(r.status); return r.json(); })
    .then(function (rel) {
      var assets = rel.assets || [];
      document.querySelectorAll('[data-download]').forEach(function (a) {
        var p = patterns[a.dataset.download];
        var asset = p && assets.filter(function (x) { return p.test(x.name); })[0];
        if (!asset) return;
        a.href = asset.browser_download_url;
        var size = a.querySelector('[data-size]');
        if (size) size.textContent = mb(asset.size);
      });
      var date = rel.published_at ? new Date(rel.published_at) : null;
      document.querySelectorAll('[data-version]').forEach(function (el) {
        el.textContent = (rel.tag_name || '').replace(/^v/, '');
      });
      document.querySelectorAll('[data-date]').forEach(function (el) {
        if (date) el.textContent = date.toLocaleDateString(root.lang === 'sq' ? 'sq-AL' : 'en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
      });
      document.querySelectorAll('[data-release-info]').forEach(function (el) { el.hidden = false; });
    })
    .catch(function () {
      // No release yet, offline, or GitHub's rate limit: the buttons keep
      // pointing at the Releases page.
      dl.forEach(function (a) { a.href = RELEASES; });
    });
})();
