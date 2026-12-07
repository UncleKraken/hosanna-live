/**
 * Output page: /output/main (audience), /output/lower-third (OBS browser
 * source, transparent) and /output/stage. Read-only; no controls.
 */
import './lib/page.css';
import { Connection } from './lib/connection';
import { Renderer, type Profile } from './lib/renderer';
import { readToken } from './lib/token';
import { createTranslator, negotiateLocale } from '@hosanna/i18n';

const role = location.pathname.split('/')[2] ?? 'main';
// The stage screen has its own page with layouts, timers and messages.
if (role === 'stage') location.replace(`/stage${location.search}${location.hash}`);
const profile: Profile = role === 'lower-third' ? 'lower-third' : role === 'stage' ? 'stage' : 'audience';
if (profile === 'lower-third') document.body.classList.add('transparent');

const t = createTranslator(negotiateLocale(navigator.languages ?? [navigator.language]));
let conn: Connection | null = null;
const renderer = new Renderer(document.getElementById('screen')!, {
  profile,
  label: (key, n) => `${t(key)}${n ? ` ${n}` : ''}`,
  clockOffset: () => conn?.clockOffset ?? 0,
});
conn = new Connection({
  client: profile === 'stage' ? 'stage' : 'output',
  token: readToken(),
  onState: (s) => renderer.update(s),
});
