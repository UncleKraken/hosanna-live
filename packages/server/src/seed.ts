/**
 * Demo content for a fresh library, so the app shows something on first run.
 * Only public-domain text is used here (Amazing Grace, John Newton, 1779,
 * with the common traditional chords).
 * The real songbooks are imported separately.
 */
import { importLyrics, newId, nowIso } from '@hosanna/core';
import type { Library } from './db.js';

const AMAZING_GRACE = `Amazing Grace

Verse 1
[G]Amazing [G7]grace! How [C]sweet the [G]sound
That saved a wretch like [D]me!
I [G]once was [G7]lost, but [C]now am [G]found;
Was [Em]blind, but [D]now I [G]see.

Verse 2
'Twas [G]grace that [G7]taught my [C]heart to [G]fear,
And grace my fears re[D]lieved;
How [G]precious [G7]did that [C]grace ap[G]pear
The [Em]hour I [D]first be[G]lieved.

Verse 3
Through [G]many [G7]dangers, [C]toils and [G]snares,
I have al[D]ready come;
'Tis [G]grace hath [G7]brought me [C]safe thus [G]far,
And [Em]grace will [D]lead me [G]home.

Verse 4
When [G]we've been [G7]there ten [C]thousand [G]years,
Bright shining as the [D]sun,
We've [G]no less [G7]days to [C]sing God's [G]praise
Than [Em]when we'd [D]first be[G]gun.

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
  const plan = library.savePlan({
    id: newId(),
    version: 1,
    createdAt: now,
    updatedAt: now,
    name: 'Demo service',
    items: [
      { id: newId(), type: 'header', title: 'Before the service' },
      { id: newId(), type: 'countdown', title: 'Service starts in', durationSec: 300 },
      { id: newId(), type: 'announcement', title: 'Welcome', text: 'Welcome\nMirë se vini' },
      { id: newId(), type: 'header', title: 'Worship' },
      { id: newId(), type: 'song', title: saved.title, refId: saved.id },
      { id: newId(), type: 'header', title: 'Word' },
      { id: newId(), type: 'scripture', title: 'John 3:16-17', reference: 'JHN 3:16-17' },
    ],
  });
  // Remembered so that joining a shared library (sync) does not copy the demo
  // song and service into it from every computer.
  library.setSetting('demoIds', [saved.id, plan.id]);
}
