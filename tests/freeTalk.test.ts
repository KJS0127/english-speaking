import { FREE_OPENINGS, pickFreeOpening } from '../src/freeTalk';

const AREAS = ['travel', 'business', 'daily', 'family'] as const;

test('each area has at least 3 openings with complete hints', () => {
  for (const a of AREAS) {
    const list = FREE_OPENINGS.filter((o) => o.area === a);
    expect(list.length, a).toBeGreaterThanOrEqual(3);
    for (const o of list) {
      expect(o.topicKo.trim()).not.toBe('');
      expect(o.topic.trim()).not.toBe('');
      expect(o.openingLine.trim()).not.toBe('');
      for (const k of ['keyword', 'phrase', 'starter', 'example'] as const) {
        expect(o.hints[k].trim(), `${o.topic}.${k}`).not.toBe('');
      }
    }
  }
});

test('picks only from areas named in interests', () => {
  for (const r of [0, 0.3, 0.99]) {
    expect(pickFreeOpening('가족', [], () => r).area).toBe('family');
  }
  const areas = new Set([0, 0.2, 0.5, 0.99].map((r) => pickFreeOpening('여행, business', [], () => r).area));
  for (const a of areas) expect(['travel', 'business']).toContain(a);
});

test('falls back to all areas when nothing matches', () => {
  const areas = new Set(FREE_OPENINGS.map((_, i) => pickFreeOpening('낚시', [], () => i / FREE_OPENINGS.length).area));
  expect(areas.size).toBe(4);
});

test('avoids recent topics when possible', () => {
  const family = FREE_OPENINGS.filter((o) => o.area === 'family');
  const recent = family.slice(1).map((o) => o.topic);
  for (const r of [0, 0.5, 0.99]) {
    expect(pickFreeOpening('family', recent, () => r)).toBe(family[0]);
  }
  const all = family.map((o) => o.topic);
  expect(family).toContain(pickFreeOpening('family', all, () => 0));
});
