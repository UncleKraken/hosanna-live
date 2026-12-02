/** Stage view for musicians and the preacher: current and next lines, clock. */
import './lib/page.css';
import { Connection } from './lib/connection';
import { Renderer } from './lib/renderer';
import { readToken } from './lib/token';
import { createTranslator, negotiateLocale } from '@hosanna/i18n';

const t = createTranslator(negotiateLocale(navigator.languages ?? [navigator.language]));
let conn: Connection | null = null;
const renderer = new Renderer(document.getElementById('screen')!, {
  profile: 'stage',
  fade: 120,
  label: (key, n) => `${t(key)}${n ? ` ${n}` : ''}`,
  clockOffset: () => conn?.clockOffset ?? 0,
});
conn = new Connection({ client: 'stage', token: readToken(), onState: (s) => renderer.update(s) });
