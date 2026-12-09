/**
 * Output page: /output/main (audience), /output/stream (livestream browser
 * source for OBS / vMix, transparent by default) and /output/stage.
 * /output/lower-third is the older name of the stream page and always draws
 * a bar. Read-only; no controls.
 */
import './lib/page.css';
import './lib/fonts';
import { streamOverridesFromQuery } from '@hosanna/core';
import { Connection } from './lib/connection';
import { Renderer, type Profile } from './lib/renderer';
import { readToken } from './lib/token';
import { createTranslator, negotiateLocale } from '@hosanna/i18n';

const role = location.pathname.split('/')[2] ?? 'main';
// The stage screen has its own page with layouts, timers and messages.
if (role === 'stage') location.replace(`/stage${location.search}${location.hash}`);
const isStream = role === 'stream' || role === 'lower-third' || role === 'livestream';
const profile: Profile = isStream ? 'stream' : role === 'stage' ? 'stage' : 'audience';
const overrides = isStream ? streamOverridesFromQuery(new URLSearchParams(location.search)) : undefined;
if (overrides && role === 'lower-third' && !overrides.style) overrides.style = 'bar';
// OBS draws the page over the camera: the page itself must be see-through, html included.
if (isStream) {
  document.documentElement.classList.add('transparent');
  document.body.classList.add('transparent');
}

const t = createTranslator(negotiateLocale(navigator.languages ?? [navigator.language]));
let conn: Connection | null = null;
const renderer = new Renderer(document.getElementById('screen')!, {
  profile,
  stream: overrides,
  label: (key, n) => `${t(key)}${n ? ` ${n}` : ''}`,
  clockOffset: () => conn?.clockOffset ?? 0,
  // A second audience screen (a TV in the foyer) can be silent: /output/main?mute=1
  ...(new URLSearchParams(location.search).has('mute') ? { sound: false } : {}),
});
conn = new Connection({
  client: profile === 'stage' ? 'stage' : 'output',
  token: readToken(),
  onState: (s) => renderer.update(s),
});
