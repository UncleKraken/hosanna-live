/**
 * Output page: /output/main (audience), /output/lower-third (OBS browser
 * source, transparent) and /output/stage. Read-only; no controls.
 */
import './lib/page.css';
import './lib/fonts';
import { Connection } from './lib/connection';
import { Renderer, type Profile } from './lib/renderer';
import { readToken } from './lib/token';
import { createTranslator, negotiateLocale } from '@hosanna/i18n';

const role = location.pathname.split('/')[2] ?? 'main';
const profile: Profile = role === 'lower-third' ? 'lower-third' : role === 'stage' ? 'stage' : 'audience';
if (profile === 'lower-third') document.body.classList.add('transparent');

const t = createTranslator(negotiateLocale(navigator.languages ?? [navigator.language]));
let conn: Connection | null = null;
const renderer = new Renderer(document.getElementById('screen')!, {
  profile,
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
