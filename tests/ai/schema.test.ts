import { parseTurnResult, RESPONSE_SCHEMA } from '../../src/ai/schema';
import { BadResponseError } from '../../src/ai/errors';

const full = {
  transcript: 'I want coffee',
  command: 'none',
  aiLine: 'Sure, what size?',
  aiLineKo: '네, 어떤 사이즈로 드릴까요?',
  hints: { keyword: 'large', phrase: 'a large one', starter: 'I would like', example: 'A large one, please.' },
  sentenceCount: 2,
  stuck: false,
  newQuestion: true,
  newTopic: false,
  topic: 'ordering coffee',
  correction: { original: 'I want coffee', better: "I'd like a coffee, please.", why: '더 공손해요', major: true },
  pronunciation: 'coffee의 f 발음이 p처럼 들려요',
  goalsDone: [1],
};

test('parseTurnResult accepts full object', () => {
  expect(parseTurnResult(full)).toEqual(full);
});

test('parseTurnResult fills defaults', () => {
  expect(parseTurnResult({ transcript: 'hi', aiLine: 'Hello' })).toEqual({
    transcript: 'hi', command: 'none', aiLine: 'Hello', aiLineKo: '',
    hints: { keyword: '', phrase: '', starter: '', example: '' },
    sentenceCount: 0, stuck: false, newQuestion: false, newTopic: false, topic: '',
    correction: null, pronunciation: null, goalsDone: [],
  });
});

test('parseTurnResult filters goalsDone to positive integers without duplicates', () => {
  expect(parseTurnResult({ ...full, goalsDone: [2, 2, '1', 0, -1, 1.5, 3] }).goalsDone).toEqual([2, 3]);
  expect(parseTurnResult({ ...full, goalsDone: 'x' }).goalsDone).toEqual([]);
});

test('parses goal and otherScenario commands', () => {
  expect(parseTurnResult({ ...full, command: 'goal' }).command).toBe('goal');
  expect(parseTurnResult({ ...full, command: 'otherScenario' }).command).toBe('otherScenario');
});

test('parseTurnResult rejects missing aiLine', () => {
  expect(() => parseTurnResult({ transcript: 'hi' })).toThrow(BadResponseError);
});

test('parseTurnResult rejects non-object', () => {
  expect(() => parseTurnResult('nope')).toThrow(BadResponseError);
  expect(() => parseTurnResult(null)).toThrow(BadResponseError);
});

test('parseTurnResult maps unknown command to none', () => {
  expect(parseTurnResult({ ...full, command: 'dance' }).command).toBe('none');
});

test('parseTurnResult drops incomplete correction', () => {
  expect(parseTurnResult({ ...full, correction: { better: 'x' } }).correction).toBeNull();
});

test('missing transcript becomes empty string', () => {
  expect(parseTurnResult({ aiLine: 'Hello' }).transcript).toBe('');
});

test('schema lists all fields as properties', () => {
  const props = Object.keys((RESPONSE_SCHEMA as { properties: object }).properties);
  expect(props.sort()).toEqual(
    ['aiLine', 'aiLineKo', 'command', 'correction', 'goalsDone', 'hints', 'newQuestion', 'newTopic', 'pronunciation', 'sentenceCount', 'stuck', 'topic', 'transcript'].sort(),
  );
});

test('newQuestion description matches the prompt: follow-ups are false', () => {
  const desc = (RESPONSE_SCHEMA as any).properties.newQuestion.description as string;
  expect(desc).toMatch(/follow-up/i);
  expect(desc).toMatch(/false/);
  expect(desc).not.toContain('not a repeat or rephrase');
});

test('parses hints, sentenceCount, stuck, newQuestion, newTopic, topic', () => {
  const r = parseTurnResult({ ...full, stuck: true, newTopic: true });
  expect(r.hints).toEqual(full.hints);
  expect(r.sentenceCount).toBe(2);
  expect(r.stuck).toBe(true);
  expect(r.newQuestion).toBe(true);
  expect(r.newTopic).toBe(true);
  expect(r.topic).toBe('ordering coffee');
});

test('missing coach fields fall back to defaults', () => {
  const r = parseTurnResult({ aiLine: 'Hello', hints: 'nope', stuck: 'yes' });
  expect(r.hints).toEqual({ keyword: '', phrase: '', starter: '', example: '' });
  expect(r.sentenceCount).toBe(0);
  expect([r.stuck, r.newQuestion, r.newTopic]).toEqual([false, false, false]);
  expect(r.topic).toBe('');
  expect(parseTurnResult({ aiLine: 'Hi', hints: { keyword: 1, example: 'ok' } }).hints)
    .toEqual({ keyword: '', phrase: '', starter: '', example: 'ok' });
});

test('sentenceCount must be a non-negative integer', () => {
  for (const bad of [-2, '3', 2.5]) expect(parseTurnResult({ ...full, sentenceCount: bad }).sentenceCount).toBe(0);
  expect(parseTurnResult({ ...full, sentenceCount: 4 }).sentenceCount).toBe(4);
});

test('correction.major defaults to false and reads true', () => {
  const c = { original: 'a', better: 'b', why: 'w' };
  expect(parseTurnResult({ ...full, correction: c }).correction?.major).toBe(false);
  expect(parseTurnResult({ ...full, correction: { ...c, major: true } }).correction?.major).toBe(true);
});

test('schema requires the new fields', () => {
  const req = (RESPONSE_SCHEMA as { required: readonly string[] }).required;
  for (const k of ['hints', 'sentenceCount', 'stuck', 'newQuestion', 'newTopic', 'topic']) expect(req).toContain(k);
  expect(req).not.toContain('suggestedReply');
  expect((RESPONSE_SCHEMA.properties.correction as { required: readonly string[] }).required).toContain('major');
});
