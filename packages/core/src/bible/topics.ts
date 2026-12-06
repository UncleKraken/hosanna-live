/**
 * Ready-made verse lists for the moments an operator is asked "put up a verse
 * about hope". Typing a topic word in either language (love, dashuri, hope,
 * shpresë...) offers these verses. References use USFM codes, so they work
 * with any installed translation.
 */
import { fold } from '../text/fold.js';

export interface BibleTopic {
  id: string;
  names: Record<string, string>;
  /** Extra words that find this topic, any language, any accents. */
  keywords: string[];
  refs: string[];
}

export const BIBLE_TOPICS: BibleTopic[] = [
  {
    id: 'love',
    names: { en: 'Love', sq: 'Dashuria' },
    keywords: ['love', 'loved', 'dashuri', 'dashuria', 'dashuroj'],
    refs: ['JHN 3:16', '1CO 13:4-7', '1JN 4:8', 'ROM 8:38-39', 'JHN 15:13', '1JN 4:19'],
  },
  {
    id: 'faith',
    names: { en: 'Faith', sq: 'Besimi' },
    keywords: ['faith', 'believe', 'besim', 'besimi', 'besoj', 'besojme'],
    refs: ['HEB 11:1', 'HEB 11:6', 'EPH 2:8-9', 'MRK 11:24', 'ROM 10:17', 'PRO 3:5-6'],
  },
  {
    id: 'hope',
    names: { en: 'Hope', sq: 'Shpresa' },
    keywords: ['hope', 'future', 'shprese', 'shpresa', 'ardhmeri'],
    refs: ['JER 29:11', 'ROM 15:13', 'ISA 40:31', 'LAM 3:22-23', 'ROM 5:3-5', 'PSA 42:11'],
  },
  {
    id: 'peace',
    names: { en: 'Peace', sq: 'Paqja' },
    keywords: ['peace', 'anxiety', 'worry', 'rest', 'paqe', 'paqja', 'shqetesim', 'prehje'],
    refs: ['JHN 14:27', 'PHP 4:6-7', 'ISA 26:3', 'MAT 11:28-30', 'NUM 6:24-26', '1PE 5:7'],
  },
  {
    id: 'strength',
    names: { en: 'Strength', sq: 'Forca' },
    keywords: ['strength', 'strong', 'courage', 'fear', 'force', 'forca', 'guxim', 'frike'],
    refs: ['PHP 4:13', 'ISA 41:10', 'JOS 1:9', 'PSA 46:1', '2CO 12:9', 'PSA 27:1'],
  },
  {
    id: 'salvation',
    names: { en: 'Salvation', sq: 'Shpëtimi' },
    keywords: ['salvation', 'saved', 'gospel', 'shpetim', 'shpetimi', 'ungjill'],
    refs: ['ROM 10:9-10', 'ACT 4:12', 'EPH 2:8-9', 'ROM 6:23', 'JHN 14:6', 'ROM 5:8'],
  },
  {
    id: 'prayer',
    names: { en: 'Prayer', sq: 'Lutja' },
    keywords: ['prayer', 'pray', 'lutje', 'lutja', 'lutem'],
    refs: ['MAT 6:9-13', '1TH 5:16-18', 'JAS 5:16', 'PHP 4:6', 'MAT 7:7', 'JER 33:3'],
  },
  {
    id: 'comfort',
    names: { en: 'Comfort', sq: 'Ngushëllimi' },
    keywords: ['comfort', 'grief', 'funeral', 'ngushellim', 'ngushellimi', 'zi', 'varrim'],
    refs: ['PSA 23', 'MAT 5:4', '2CO 1:3-4', 'PSA 34:18', 'REV 21:4', 'JHN 11:25-26'],
  },
  {
    id: 'praise',
    names: { en: 'Praise', sq: 'Lavdërimi' },
    keywords: ['praise', 'worship', 'thanks', 'lavderim', 'lavdi', 'adhurim', 'falenderim'],
    refs: ['PSA 100', 'PSA 150', 'PSA 103:1-5', 'HEB 13:15', 'PSA 34:1-3', 'PSA 95:1-6'],
  },
  {
    id: 'christmas',
    names: { en: 'Christmas', sq: 'Krishtlindja' },
    keywords: ['christmas', 'birth', 'krishtlindje', 'krishtlindja', 'lindja'],
    refs: ['LUK 2:10-11', 'ISA 9:6', 'MAT 1:23', 'JHN 1:14', 'LUK 2:14', 'MIC 5:2'],
  },
  {
    id: 'easter',
    names: { en: 'Easter', sq: 'Pashkët' },
    keywords: ['easter', 'resurrection', 'cross', 'pashke', 'pashket', 'ringjallje', 'kryq'],
    refs: ['MAT 28:6', '1CO 15:3-4', 'JHN 11:25', 'ISA 53:5', 'ROM 6:4', 'LUK 24:6-7'],
  },
  {
    id: 'communion',
    names: { en: 'Communion', sq: 'Darka e Zotit' },
    keywords: ['communion', 'lords supper', 'darka', 'kungim'],
    refs: ['1CO 11:23-26', 'LUK 22:19-20', 'JHN 6:35', 'MAT 26:26-28'],
  },
  {
    id: 'baptism',
    names: { en: 'Baptism', sq: 'Pagëzimi' },
    keywords: ['baptism', 'baptize', 'pagezim', 'pagezimi'],
    refs: ['MAT 28:19-20', 'ROM 6:3-4', 'ACT 2:38', 'GAL 3:27'],
  },
  {
    id: 'marriage',
    names: { en: 'Marriage', sq: 'Martesa' },
    keywords: ['marriage', 'wedding', 'martese', 'martesa', 'dasme'],
    refs: ['GEN 2:24', 'EPH 5:25', '1CO 13:4-7', 'ECC 4:12', 'COL 3:14', 'RUT 1:16'],
  },
];

export function topicName(topic: BibleTopic, lang = 'en'): string {
  return topic.names[lang] ?? topic.names.en!;
}

/** Topics whose name or keywords start with any word of the query (accents ignored). */
export function findTopics(query: string): BibleTopic[] {
  const words = fold(query).split(' ').filter((w) => w.length >= 3);
  if (!words.length) return [];
  return BIBLE_TOPICS.filter((t) => {
    const keys = [...t.keywords, ...Object.values(t.names)].map(fold);
    return words.some((w) => keys.some((k) => k.startsWith(w) || (w.length >= 5 && w.startsWith(k))));
  });
}
