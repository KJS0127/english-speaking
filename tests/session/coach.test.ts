import { startQuestion, nextHint, afterTurn, countFail, keyCorrections, MAX_KEY_CORRECTIONS } from '../../src/session/coach';
import type { Hints } from '../../src/ai/schema';
import type { TurnRec } from '../../src/store/db';

const H: Hints = { keyword: 'coffee', phrase: 'a cup of coffee', starter: 'I would like', example: 'I would like a cup of coffee.' };
const turnFields = { hints: H, stuck: false, newQuestion: false, newTopic: false, sentenceCount: 0 };

describe('hint ladder', () => {
  test('hints go keyword → phrase → starter', () => {
    let s = startQuestion(H);
    const kinds: string[] = [];
    for (let i = 0; i < 3; i++) {
      const r = nextHint(s);
      kinds.push(r.kind);
      s = r.state;
    }
    expect(kinds).toEqual(['keyword', 'phrase', 'starter']);
    expect(s.step).toBe(3);
  });

  test('after starter, fewer than 2 fails gives tryAgain with the starter', () => {
    let s = { ...startQuestion(H), step: 3, fails: 1 };
    const r = nextHint(s);
    expect(r.kind).toBe('tryAgain');
    expect(r.text).toBe(H.starter);
    expect(r.state.step).toBe(3);
  });

  test('after starter, 2 fails gives the example', () => {
    const r = nextHint({ ...startQuestion(H), step: 3, fails: 2 });
    expect(r.kind).toBe('example');
    expect(r.text).toBe(H.example);
    expect(r.state.step).toBe(3);
  });

  test('empty hint steps are skipped', () => {
    const r = nextHint(startQuestion({ ...H, keyword: '' }));
    expect(r.kind).toBe('phrase');
    expect(r.state.step).toBe(2);
    const r2 = nextHint({ ...startQuestion({ ...H, keyword: '', phrase: '', starter: '' }), fails: 2 });
    expect(r2.kind).toBe('example');
  });

  test('all-empty hints return an empty tryAgain without looping', () => {
    const empty: Hints = { keyword: '', phrase: '', starter: '', example: '' };
    const r = nextHint(startQuestion(empty));
    expect(r.kind).toBe('tryAgain');
    expect(r.text).toBe('');
  });
});

describe('afterTurn', () => {
  test('stuck turn counts a fail and keeps the step', () => {
    const s = { ...startQuestion(H), step: 2 };
    const n = afterTurn(s, { ...turnFields, stuck: true, sentenceCount: 3 });
    expect(n.fails).toBe(1);
    expect(n.step).toBe(2);
    expect(n.sentences).toBe(0);
  });

  test('replaces hints with the new response hints', () => {
    const next: Hints = { ...H, keyword: 'tea' };
    expect(afterTurn(startQuestion(H), { ...turnFields, hints: next }).hints.keyword).toBe('tea');
  });

  test('an answered (non-stuck) follow-up resets step and fails for a fresh ladder', () => {
    const s = { ...startQuestion(H), step: 3, fails: 2 };
    const n = afterTurn(s, { ...turnFields, newQuestion: false, stuck: false });
    expect(n.step).toBe(0);
    expect(n.fails).toBe(0);
  });

  test('newQuestion resets step and fails', () => {
    const s = { ...startQuestion(H), step: 3, fails: 2 };
    const n = afterTurn(s, { ...turnFields, newQuestion: true });
    expect(n.step).toBe(0);
    expect(n.fails).toBe(0);
  });

  test('sentences add up within a topic and reset to 0 on newTopic', () => {
    let s = startQuestion(H);
    s = afterTurn(s, { ...turnFields, sentenceCount: 2 });
    s = afterTurn(s, { ...turnFields, sentenceCount: 1 });
    expect(s.sentences).toBe(3);
    s = afterTurn(s, { ...turnFields, sentenceCount: 2, newTopic: true });
    expect(s.sentences).toBe(0);
  });
});

test('countFail adds one fail', () => {
  const s = startQuestion(H);
  expect(countFail(s).fails).toBe(1);
  expect(s.fails).toBe(0);
});

describe('keyCorrections', () => {
  const t = (id: string, major: boolean | undefined): TurnRec => ({
    id, sessionId: 's', idx: 0, at: 0, transcript: '', aiLine: '', pronunciation: null,
    correction: major === undefined && id === 'none' ? null : ({ original: 'a', better: 'b', why: '', major } as TurnRec['correction']),
  });

  test('returns at most 2 major corrections in order and ignores minor ones', () => {
    const turns = [t('m1', false), t('M1', true), t('m2', false), t('M2', true), t('M3', true)];
    expect(MAX_KEY_CORRECTIONS).toBe(2);
    expect(keyCorrections(turns).map((x) => x.id)).toEqual(['M1', 'M2']);
  });

  test('ignores null corrections and legacy ones without major', () => {
    expect(keyCorrections([t('none', undefined), t('legacy', undefined)])).toEqual([]);
  });
});
