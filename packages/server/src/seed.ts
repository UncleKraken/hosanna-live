/**
 * Demo content for a fresh library, so the app shows something on first run.
 * Only public-domain text is used here (Amazing Grace, John Newton, 1779).
 * The real songbooks are imported separately.
 */
import { importLyrics, newId, nowIso } from '@hosanna/core';
import type { Library } from './db.js';

const AMAZING_GRACE = `Amazing Grace

Verse 1
Amazing grace! How sweet the sound
That saved a wretch like me!
I once was lost, but now am found;
Was blind, but now I see.

Verse 2
'Twas grace that taught my heart to fear,
And grace my fears relieved;
How precious did that grace appear
The hour I first believed.

Verse 3
Through many dangers, toils and snares,
I have already come;
'Tis grace hath brought me safe thus far,
And grace will lead me home.

Verse 4
When we've been there ten thousand years,
Bright shining as the sun,
We've no less days to sing God's praise
Than when we'd first begun.

Words: John Newton`;

export function seedLibrary(library: Library): void {
  if (library.getSetting('seeded', false)) return;
  library.setSetting('seeded', true);
  if (library.countSongs() > 0) return;

  const grace = importLyrics(AMAZING_GRACE, { language: 'en' }).song;
  grace.license = 'public-domain';
  grace.copyright = 'Public domain';
  const saved = library.saveSong(grace);

  const now = nowIso();
  library.savePlan({
    id: newId(),
    version: 1,
    createdAt: now,
    updatedAt: now,
    name: 'Demo service',
    items: [
      { id: newId(), type: 'announcement', title: 'Welcome', text: 'Welcome\nMirë se vini' },
      { id: newId(), type: 'header', title: 'Worship' },
      { id: newId(), type: 'song', title: saved.title, refId: saved.id },
      { id: newId(), type: 'header', title: 'Word' },
      { id: newId(), type: 'scripture', title: 'John 3:16-17', reference: 'JHN 3:16-17' },
    ],
  });
}
