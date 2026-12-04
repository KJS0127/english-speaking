import 'fake-indexeddb/auto';
import { openDb, type Db } from '../../src/store/db';
import { renderHomeMode, type HomeModeDeps } from '../../src/ui/homeMode';
import { SCENARIOS } from '../../src/scenarios';
import { fallbackMission, type Mission } from '../../src/missions';
import type { FreeOpening } from '../../src/freeTalk';
import { AuthError, FatalApiError, NetworkError, QuotaError, RateLimitError } from '../../src/ai/errors';
import type { TurnResult } from '../../src/ai/schema';

let n = 0;
const flush = async () => {
  for (let i = 0; i < 5; i++) await new Promise((r) => setTimeout(r, 5));
};
const scenario = SCENARIOS[0];
const res = (over: Partial<TurnResult> = {}): TurnResult => ({
  transcript: 'I want coffee', command: 'none', aiLine: 'What size?', aiLineKo: '어떤 사이즈요?',
  hints: { keyword: '', phrase: '', starter: '', example: 'A small one, please.' }, sentenceCount: 1, stuck: false, newQuestion: true, newTopic: false, topic: '', correction: null, pronunciation: null, goalsDone: [], ...over,
});

let db: Db;
const mission: Mission = {
  titleKo: '라테 주문', goals: ['라테 주문하기', '영수증 요청하기'], situationEn: 'x', openingLine: scenario.openingLine, openingHints: { keyword: 'k', phrase: 'p', starter: 's', example: 'e' }, 
  difficulty: 2, source: 'ai',
};
let deps: HomeModeDeps;
let send: ReturnType<typeof vi.fn>;
const root = () => document.getElementById('root')!;
const q = <T extends Element>(sel: string) => root().querySelector<T>(sel)!;
const byText = (text: string) =>
  [...root().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === text)!;

beforeEach(async () => {
  document.body.innerHTML = '<div id="root"></div>';
  vi.spyOn(window, 'scrollTo').mockImplementation(() => {}); // jsdom has no scrollTo
  db = await openDb(`hm-${++n}`);
  await db.setSetting('apiKey', 'K');
  send = vi.fn().mockResolvedValue(res());
  deps = {
    db,
    mic: async () => ({ listen: async () => new Float32Array([0.1, 0.2]), close() {} }),
    send,
    speak: vi.fn().mockResolvedValue(undefined),
    unlock: () => {},
    sleep: async () => {},
    startMission: vi.fn(async () => mission),
    finishMission: vi.fn(async () => null),
  };
});

async function talk() {
  q<HTMLButtonElement>('button.mic').click();
  await flush();
}

test('opening and leaving without speaking leaves no empty session', async () => {
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await flush();
  expect(await db.listSessions()).toHaveLength(0);
});

test('no practice-method buttons; typing area is folded under 먼저 써 보기', async () => {
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  expect(root().querySelector('.levels')).toBeNull();
  expect(root().textContent).not.toContain('연습 방식');
  const details = q<HTMLDetailsElement>('details.write-first');
  expect(details.open).toBe(false);
  expect(details.querySelector('summary')!.textContent).toBe('먼저 써 보기');
  expect(details.querySelector('textarea')).not.toBeNull();
});

test('shows the opening line', async () => {
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  expect(q('.chat').textContent).toContain(scenario.openingLine);
});

test('typed text is sent as typedText; the mic works without it', async () => {
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  expect(q<HTMLButtonElement>('button.mic').disabled).toBe(false);
  await talk();
  expect(send.mock.calls[0][0].typedText).toBeUndefined();
  const ta = q<HTMLTextAreaElement>('textarea');
  ta.value = 'I want a latte';
  await talk();
  expect(send.mock.calls[1][0].typedText).toBe('I want a latte');
  expect(send.mock.calls[1][0].mode).toBe('home');
  expect(send.mock.calls[1][1]).toBe('K');
  expect(ta.value).toBe('');
});

test('request carries kind, profile text and topic', async () => {
  await db.setSetting('profile', { interests: '요리' });
  send.mockResolvedValueOnce(res({ topic: 'coffee order', sentenceCount: 2 })).mockResolvedValueOnce(res());
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  await talk();
  const [first, second] = send.mock.calls.map((c) => c[0]);
  expect(first.kind).toBe('roleplay');
  expect(first.scenario).toBe(scenario);
  expect(first.profile).toContain('Interests: 요리');
  expect(first.topic).toBe('');
  expect(first.topicSentences).toBeUndefined();
  expect(second.topic).toBe('coffee order');
  expect(second.topicSentences).toBeUndefined();
});

test('the profile is loaded once per screen, not every turn', async () => {
  const spy = vi.spyOn(db, 'getSetting');
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  await talk();
  expect(spy.mock.calls.filter((c) => c[0] === 'profile')).toHaveLength(1);
});

describe('staged hints', () => {
  const hintText = () => q('.hintbox').textContent;

  test('hint before the first answer shows the opening keyword hint', async () => {
    // AI mission generation failed: the fallback mission still carries the scenario's opening hints
    deps.startMission = vi.fn(async (s) => fallbackMission(s, 1, []));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    byText('힌트').click();
    expect(q<HTMLElement>('.hintbox').hidden).toBe(false);
    expect(hintText()).toBe(`핵심 단어${scenario.openingHints.keyword}`);
  });

  test('hint presses go keyword, phrase, starter, then 한 번 더 말해 보세요 without fails', async () => {
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    const seen: string[] = [];
    for (let i = 0; i < 4; i++) {
      byText('힌트').click();
      seen.push(hintText()!);
    }
    expect(seen).toEqual(['핵심 단어k', '짧은 표현p', '이렇게 시작해 보세요s', '한 번 더 말해 보세요. 이렇게 시작해 보세요s']);
  });

  test('after two empty recordings the 4th hint shows the example with the 바꿔 말해 보세요 guide', async () => {
    send.mockResolvedValue(res({ transcript: '' }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    for (let i = 0; i < 3; i++) byText('힌트').click();
    await talk();
    await talk();
    expect(q('.status').textContent).toBe('잘 못 들었어요. 다시 말해 주세요.');
    byText('힌트').click();
    expect(hintText()).toBe('예시 문장 (그대로 읽지 말고 내 상황에 맞게 바꿔 말해 보세요)e');
  });

  test('tapping 다 말했어요 with nothing recorded counts as a failed try', async () => {
    deps.mic = async () => ({
      listen: (o: any = {}) =>
        new Promise((_r, rej) => o.finish?.addEventListener('abort', () => rej(new DOMException('a', 'AbortError')))),
      close() {},
    });
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    for (let i = 0; i < 3; i++) byText('힌트').click();
    for (let i = 0; i < 2; i++) {
      q<HTMLButtonElement>('button.mic').click();
      await flush();
      q<HTMLButtonElement>('button.mic').click();
      await flush();
    }
    expect(send).not.toHaveBeenCalled();
    byText('힌트').click();
    expect(hintText()).toBe('예시 문장 (그대로 읽지 말고 내 상황에 맞게 바꿔 말해 보세요)e');
  });

  test('an empty hint repeats the current question instead of a blank label', async () => {
    send.mockResolvedValue(res({ aiLine: 'Which size?' })); // only the example hint is filled
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    byText('힌트').click();
    expect(q('.hintbox').textContent).toContain('Which size?');
    expect(q('.hint-text').textContent).not.toBe('');
    expect(deps.speak).toHaveBeenLastCalledWith('Which size?', expect.anything());
  });

  test('a stuck answer keeps the hint box open', async () => {
    send.mockResolvedValue(res({ transcript: "I don't know", stuck: true, newQuestion: false }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    byText('힌트').click();
    await talk();
    expect(q<HTMLElement>('.hintbox').hidden).toBe(false);
  });

  test('a spoken answer closes the hint box and saves the highest hint level of the turn', async () => {
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    byText('힌트').click();
    byText('힌트').click();
    await talk();
    expect(q<HTMLElement>('.hintbox').hidden).toBe(true);
    await talk();
    const turns = await db.getTurns((await db.listSessions())[0].id);
    expect(turns.map((t) => t.hintLevel)).toEqual([2, 0]);
    expect(turns[0]).toMatchObject({ sentenceCount: 1, stuck: false });
  });

  test('a new question restarts the ladder with the new hints', async () => {
    send.mockResolvedValue(res({ hints: { keyword: 'size', phrase: 'A small…', starter: 'I want a', example: 'A small one.' } }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    byText('힌트').click();
    await talk();
    byText('힌트').click();
    expect(hintText()).toBe('핵심 단어size');
  });

  test('voice commands: hint shows the next hint, korean shows the meaning', async () => {
    send
      .mockResolvedValueOnce(res({ hints: { keyword: 'size', phrase: 'A small…', starter: 'I want a', example: 'A small one.' } }))
      .mockResolvedValueOnce(res({ command: 'hint', aiLine: 'OK', hints: { keyword: 'x', phrase: 'x', starter: 'x', example: 'x' } }))
      .mockResolvedValueOnce(res({ command: 'korean', aiLine: 'OK' }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    await talk();
    expect(hintText()).toBe('핵심 단어size');
    await talk();
    expect(hintText()).toContain('어떤 사이즈요?');
  });
});

test('turn shows transcript and AI line, speaks it and saves it', async () => {
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  expect(q('.chat').textContent).toContain('I want coffee');
  expect(q('.chat').textContent).toContain('What size?');
  expect(deps.speak).toHaveBeenCalledWith('What size?', expect.objectContaining({ lang: 'en-US' }));
  const sessions = await db.listSessions();
  expect(sessions).toHaveLength(1);
  expect(await db.getTurns(sessions[0].id)).toHaveLength(1);
});

test('after a reply the page scrolls to the very bottom (above the bottom bar)', async () => {
  const spy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  expect(spy).toHaveBeenLastCalledWith(expect.objectContaining({ top: document.documentElement.scrollHeight }));
  spy.mockRestore();
});

test('mark dot appears only for major corrections', async () => {
  send
    .mockResolvedValueOnce(res({ correction: { original: 'I want coffee', better: "I'd like a coffee", why: '공손', major: false }, pronunciation: 'f 발음' }))
    .mockResolvedValueOnce(res({ correction: { original: 'I want coffee', better: "I'd like a coffee", why: '공손', major: true } }));
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  expect(root().querySelector('.bubble.me .mark')).toBeNull();
  await talk();
  const marks = root().querySelectorAll('.bubble.me .mark');
  expect(marks).toHaveLength(1);
  expect(marks[0].textContent).toBe('•');
  expect(q('.chat').textContent).not.toContain("I'd like a coffee");
});

test('ending conversation shows all corrections and pronunciation notes', async () => {
  send.mockResolvedValue(
    res({ correction: { original: 'I want coffee', better: "I'd like a coffee", why: '더 공손해요', major: false }, pronunciation: 'f 발음 주의' }),
  );
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  byText('대화 끝내기').click();
  await flush();
  const text = q('.summary').textContent!;
  expect(text).toContain("I'd like a coffee");
  expect(text).toContain('더 공손해요');
  expect(text).toContain('f 발음 주의');
  expect((await db.listSessions())[0].endedAt).not.toBeNull();
});

test('empty transcript asks to say again and saves nothing', async () => {
  send.mockResolvedValue(res({ transcript: '' }));
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  expect(q('.status').textContent).toBe('잘 못 들었어요. 다시 말해 주세요.');
  expect(await db.listSessions()).toHaveLength(0);
});

test('AuthError shows message with link to settings', async () => {
  send.mockRejectedValue(new AuthError('x'));
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  expect(q('.status').textContent).toContain('API 키에 문제가 있어요');
  expect(q('.status a[href="#/settings"]')).not.toBeNull();
});

test('FatalApiError shows the API detail so the cause can be found', async () => {
  send.mockRejectedValue(new FatalApiError('gemini-3.5-flash-lite (HTTP 400): Unknown name "foo"'));
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  expect(q('.status').textContent).toContain('앱 설정에 문제가 있어요');
  expect(q('.status').textContent).toContain('Unknown name "foo"');
});

test('RateLimitError asks to wait and keeps mic enabled', async () => {
  send.mockRejectedValue(new RateLimitError('x', 5000));
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  expect(q('.status').textContent).toContain('잠시 후에 다시 눌러 주세요');
  expect(q<HTMLButtonElement>('button.mic').disabled).toBe(false);
});

test('tapping "다 말했어요" while listening sends what was said right away', async () => {
  const seen: any[] = [];
  deps.mic = async () => ({
    listen: (o: any = {}) => {
      seen.push(o);
      return new Promise((resolve) => o.finish?.addEventListener('abort', () => resolve(new Float32Array([0.1, 0.2]))));
    },
    close() {},
  });
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  q<HTMLButtonElement>('button.mic').click();
  await flush();
  expect(q('button.mic').textContent).toBe('■ 다 말했어요');
  expect(seen[0].silenceMs).toBe(2000);
  q<HTMLButtonElement>('button.mic').click();
  await flush();
  expect(send).toHaveBeenCalledTimes(1);
  expect(q('.chat').textContent).toContain('What size?');
  expect(q('button.mic').textContent).toBe('🎤 말하기');
});

test('"다 말했어요" with nothing recorded just stops listening quietly', async () => {
  deps.mic = async () => ({
    listen: (o: any = {}) =>
      new Promise((_r, rej) => o.finish?.addEventListener('abort', () => rej(new DOMException('a', 'AbortError')))),
    close() {},
  });
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  q<HTMLButtonElement>('button.mic').click();
  await flush();
  q<HTMLButtonElement>('button.mic').click();
  await flush();
  expect(send).not.toHaveBeenCalled();
  expect(q('button.mic').textContent).toBe('🎤 말하기');
  expect(q('.status').textContent).toBe('');
});

test('leaving the page closes the mic and ends the session', async () => {
  let closed = 0;
  deps.mic = async () => ({ listen: async () => new Float32Array([0.1]), close() { closed++; } });
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  window.dispatchEvent(new HashChangeEvent('hashchange'));
  await flush();
  expect(closed).toBe(1);
  expect((await db.listSessions())[0].endedAt).not.toBeNull();
});

test('QuotaError shows 오늘 무료 사용량이 끝났어요 and disables mic', async () => {
  send.mockRejectedValue(new QuotaError('x'));
  await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
  await talk();
  expect(q('.status').textContent).toContain('오늘 무료 사용량이 끝났어요');
  expect(q<HTMLButtonElement>('button.mic').disabled).toBe(true);
});

describe('missions', () => {
  test('shows a preparing message with the mic locked, then the goal card with level', async () => {
    let resolve!: (m: Mission) => void;
    deps.startMission = vi.fn(() => new Promise<Mission>((r) => (resolve = r)));
    const p = renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await flush();
    expect(root().textContent).toContain('이번 목표를 준비하고 있어요');
    expect(q<HTMLButtonElement>('button.mic').disabled).toBe(true);
    resolve(mission);
    await p;
    expect(q('.goals').textContent).toContain('라테 주문');
    expect(q('.goals').textContent).toContain('2단계');
    expect([...root().querySelectorAll('.goals li')].map((li) => li.textContent)).toEqual(['라테 주문하기', '영수증 요청하기']);
    expect(q<HTMLButtonElement>('button.mic').disabled).toBe(false);
  });

  test('goal checkbox updates when goalsDone arrives and mission is sent with the turn', async () => {
    send.mockResolvedValue(res({ goalsDone: [1] }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    const items = [...root().querySelectorAll('.goals li')];
    expect(items.map((li) => li.getAttribute('data-done'))).toEqual(['true', 'false']);
    expect(send.mock.calls[0][0].mission).toBe(mission);
    expect(send.mock.calls[0][0].achieved).toEqual([]);
    expect(send.mock.calls[0][0].exchanges).toBe(0);
  });

  test('session is saved with mission fields', async () => {
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    expect((await db.listSessions())[0]).toMatchObject({ missionTitle: '라테 주문', goals: mission.goals, difficulty: 2 });
  });

  test('all goals shows success with level-up text and a next-mission button', async () => {
    (deps.finishMission as any).mockResolvedValue('up');
    send.mockResolvedValueOnce(res({ goalsDone: [1] })).mockResolvedValueOnce(res({ goalsDone: [2] }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    await talk();
    // difficulty 2 needs at least 4 exchanges: goals are done but the role-play continues
    expect(root().textContent).not.toContain('목표 달성');
    expect(deps.finishMission).not.toHaveBeenCalled();
    await talk();
    await talk();
    expect(root().textContent).toContain('목표 달성');
    expect(root().textContent).toContain('3단계로 올라갔어요!');
    expect(deps.finishMission).toHaveBeenCalledTimes(1);
    expect(deps.finishMission).toHaveBeenCalledWith(scenario.id, { achieved: true, userTurns: 4, corrections: 0 });
    expect((await db.listSessions())[0].achieved).toBe(true);
    byText('다음 목표').click();
    await flush();
    expect(deps.startMission).toHaveBeenCalledTimes(2);
  });

  test('leaving evaluates the unfinished mission once', async () => {
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await flush();
    expect(deps.finishMission).toHaveBeenCalledTimes(1);
    expect(deps.finishMission).toHaveBeenCalledWith(scenario.id, { achieved: false, userTurns: 1, corrections: 0 });
  });

  test('next command evaluates and starts a new mission in the same scenario', async () => {
    send.mockResolvedValueOnce(res()).mockResolvedValueOnce(res({ command: 'next', aiLine: 'OK' }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    await talk();
    expect(deps.finishMission).toHaveBeenCalledTimes(1);
    expect(deps.startMission).toHaveBeenCalledTimes(2);
  });
});

describe('review fixes', () => {
  test('ending after a quota error does not evaluate difficulty', async () => {
    send.mockResolvedValueOnce(res()).mockResolvedValueOnce(res()).mockRejectedValueOnce(new QuotaError('x'));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    await talk();
    await talk();
    byText('대화 끝내기').click();
    await flush();
    expect(deps.finishMission).not.toHaveBeenCalled();
    expect((await db.listSessions())[0].endedAt).not.toBeNull();
  });

  test('leaving while the final reply is spoken still counts as achieved', async () => {
    let finishSpeak!: () => void;
    deps.speak = vi.fn((text: string) => (text === 'What size?' ? new Promise<void>((r) => (finishSpeak = r)) : Promise.resolve()));
    send.mockResolvedValue(res({ goalsDone: [1, 2] }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    q<HTMLButtonElement>('button.mic').click();
    await flush();
    window.dispatchEvent(new HashChangeEvent('hashchange'));
    await flush();
    finishSpeak();
    await flush();
    expect(deps.finishMission).toHaveBeenCalledTimes(1);
    expect(deps.finishMission).toHaveBeenCalledWith(scenario.id, { achieved: true, userTurns: 1, corrections: 0 });
  });
});

describe('connection problems', () => {
  test('retries automatically when the server is busy, then shows the reply', async () => {
    send.mockRejectedValueOnce(Object.assign(new NetworkError('503'), { reason: 'busy' })).mockResolvedValueOnce(res());
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    expect(send).toHaveBeenCalledTimes(2);
    expect(q('.chat').textContent).toContain('What size?');
  });

  test('after retries, a busy server gets its own message (not "check the internet")', async () => {
    send.mockRejectedValue(Object.assign(new NetworkError('503'), { reason: 'busy' }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    expect(send).toHaveBeenCalledTimes(3);
    expect(q('.status').textContent).toContain('AI 서버가 바빠요');
    expect(q('.status').textContent).not.toContain('인터넷 연결');
  });

  test('a slow reply gets a timeout message', async () => {
    send.mockRejectedValue(Object.assign(new NetworkError('t'), { reason: 'timeout' }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    expect(q('.status').textContent).toContain('응답이 늦어요');
  });

  test('a status message scrolls the page so the newest message stays above the bottom bar', async () => {
    const spy = vi.spyOn(window, 'scrollTo').mockImplementation(() => {});
    send.mockRejectedValue(Object.assign(new NetworkError('t'), { reason: 'timeout' }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    spy.mockClear();
    await talk();
    expect(spy).toHaveBeenCalled();
    spy.mockRestore();
  });
});

describe('summary', () => {
  const fix = (n: number, major: boolean) => ({ original: `bad ${n}`, better: `good ${n}`, why: `why ${n}`, major });

  test('summary shows at most 2 major corrections and folds the rest', async () => {
    send
      .mockResolvedValueOnce(res({ transcript: 'one', correction: fix(1, true) }))
      .mockResolvedValueOnce(res({ transcript: 'two', correction: fix(2, false), pronunciation: 'th 발음' }))
      .mockResolvedValueOnce(res({ transcript: 'three', correction: fix(3, true) }))
      .mockResolvedValueOnce(res({ transcript: 'four', correction: fix(4, true) }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    for (let i = 0; i < 4; i++) await talk();
    byText('대화 끝내기').click();
    await flush();
    expect(q('h1').textContent).toBe('오늘의 피드백');
    const key = q('.key-fixes');
    expect(key.textContent).toContain('꼭 고칠 것');
    const items = [...key.querySelectorAll('.item')];
    expect(items).toHaveLength(2);
    expect(items[0].textContent).toContain('내가 한 말: one');
    expect(items[0].textContent).toContain('더 자연스럽게: good 1');
    expect(items[0].textContent).toContain('why 1');
    expect(items[1].textContent).toContain('good 3');
    expect(key.textContent).not.toContain('good 4');
    const more = q<HTMLDetailsElement>('.summary details');
    expect(more.open).toBe(false);
    expect(more.querySelector('summary')!.textContent).toBe('나머지 기록 더 보기');
    expect(more.textContent).toContain('good 2');
    expect(more.textContent).toContain('th 발음');
    expect(more.textContent).toContain('good 4');
    expect(more.textContent).not.toContain('good 1');
    items[0].querySelector('button')!.click();
    expect(deps.speak).toHaveBeenLastCalledWith('good 1', expect.anything());
  });

  test('summary says 의미 전달에 문제 없었어요 when there is no major correction', async () => {
    send.mockResolvedValue(res({ correction: fix(1, false) }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    await talk();
    byText('대화 끝내기').click();
    await flush();
    expect(q('.summary').textContent).toContain('의미 전달에 문제 없었어요. 잘했어요!');
    expect(q('.summary details').textContent).toContain('good 1');
  });
});

describe('free talk', () => {
  const opening: FreeOpening = {
    area: 'daily', topicKo: '주말 보내기', topic: 'weekend plans', openingLine: 'What do you usually do on weekends?',
    hints: { keyword: 'weekend', phrase: 'I usually…', starter: 'On weekends, I…', example: 'On weekends, I walk.' },
  };
  let pickFree: ReturnType<typeof vi.fn>;
  beforeEach(() => {
    pickFree = vi.fn(() => opening);
    deps.pickFree = pickFree;
  });

  test('a free-kind render no longer redirects home', async () => {
    location.hash = '#/home/free';
    await renderHomeMode(root(), deps, { kind: 'free', scenario: null });
    expect(location.hash).toBe('#/home/free');
    expect(q('.chat').textContent).toContain(opening.openingLine);
  });

  test('free talk shows the topic card, counts sentences, and never calls startMission or finishMission', async () => {
    await db.setSetting('profile', { interests: '가족' });
    send.mockResolvedValueOnce(res({ sentenceCount: 2, topic: 'weekend hiking' })).mockResolvedValueOnce(res({ sentenceCount: 1 }));
    await renderHomeMode(root(), deps, { kind: 'free', scenario: null });
    expect(pickFree.mock.calls[0][0]).toBe('가족');
    const card = () => q('.topic-card').textContent;
    expect(card()).toContain('💬 주말 보내기');
    expect(card()).toContain('weekend plans');
    expect(card()).toContain('이번 주제 문장 수: 0');
    await talk();
    expect(card()).toContain('weekend hiking');
    expect(card()).toContain('이번 주제 문장 수: 2');
    await talk();
    expect(card()).toContain('이번 주제 문장 수: 3');
    byText('대화 끝내기').click();
    await flush();
    expect(deps.startMission).not.toHaveBeenCalled();
    expect(deps.finishMission).not.toHaveBeenCalled();
  });

  test('free talk requests carry kind free, no scenario, the topic and its sentence count', async () => {
    send.mockResolvedValueOnce(res({ sentenceCount: 2, topic: 'weekend hiking' })).mockResolvedValueOnce(res());
    await renderHomeMode(root(), deps, { kind: 'free', scenario: null });
    await talk();
    await talk();
    const [first, second] = send.mock.calls.map((c) => c[0]);
    expect(first).toMatchObject({ kind: 'free', scenario: null, topic: 'weekend plans', topicSentences: 0 });
    expect(first.mission).toBeUndefined();
    expect(first.history).toEqual([{ role: 'ai', text: opening.openingLine }]);
    expect(second).toMatchObject({ topic: 'weekend hiking', topicSentences: 2 });
  });

  test('free talk hint starts from the opening hints', async () => {
    await renderHomeMode(root(), deps, { kind: 'free', scenario: null });
    byText('힌트').click();
    expect(q('.hintbox').textContent).toBe('핵심 단어weekend');
  });

  test('free talk saves the session with kind free and the topic as title', async () => {
    await renderHomeMode(root(), deps, { kind: 'free', scenario: null });
    await talk();
    expect((await db.listSessions())[0]).toMatchObject({ kind: 'free', missionTitle: '주말 보내기', scenarioId: 'free' });
  });

  test('goal command in free talk explains there are no goals', async () => {
    send.mockResolvedValue(res({ command: 'goal', aiLine: 'OK' }));
    await renderHomeMode(root(), deps, { kind: 'free', scenario: null });
    await talk();
    expect(q('.status').textContent).toBe('프리토킹에는 목표가 없어요. 편하게 이야기해요.');
  });

  test('다른 주제 after the summary starts a new topic that avoids the ones used', async () => {
    await renderHomeMode(root(), deps, { kind: 'free', scenario: null });
    await talk();
    byText('대화 끝내기').click();
    await flush();
    expect(q('h1').textContent).toBe('오늘의 피드백');
    expect(byText('다음 목표')).toBeUndefined();
    byText('다른 주제').click();
    await flush();
    expect(pickFree).toHaveBeenCalledTimes(2);
    expect(pickFree.mock.calls[1][1]).toContain('weekend plans');
    expect(q('.topic-card')).not.toBeNull();
  });

  test('next command starts a new topic without evaluating anything', async () => {
    send.mockResolvedValueOnce(res()).mockResolvedValueOnce(res({ command: 'next', aiLine: 'OK' }));
    await renderHomeMode(root(), deps, { kind: 'free', scenario: null });
    await talk();
    await talk();
    expect(pickFree).toHaveBeenCalledTimes(2);
    expect(deps.finishMission).not.toHaveBeenCalled();
    expect((await db.listSessions())[0].endedAt).not.toBeNull();
  });
});

describe('fixes after review', () => {
  test('a reply that arrives after 대화 끝내기 is dropped: no turn saved, nothing spoken', async () => {
    let reply!: (r: TurnResult) => void;
    send.mockImplementation(() => new Promise<TurnResult>((r) => (reply = r)));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    const addTurn = vi.spyOn(db, 'addTurn');
    q<HTMLButtonElement>('button.mic').click();
    await flush();
    expect(send).toHaveBeenCalledTimes(1);
    byText('대화 끝내기').click();
    await flush();
    reply(res());
    await flush();
    expect(addTurn).not.toHaveBeenCalled();
    expect(await db.listSessions()).toHaveLength(0);
    expect(deps.speak).not.toHaveBeenCalled();
    expect(root().textContent).not.toContain('What size?');
  });

  test('the 힌트 button is disabled while listening or thinking', async () => {
    let reply!: (r: TurnResult) => void;
    send.mockImplementation(() => new Promise<TurnResult>((r) => (reply = r)));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    expect(byText('힌트').disabled).toBe(false);
    q<HTMLButtonElement>('button.mic').click();
    await flush();
    expect(byText('힌트').disabled).toBe(true);
    reply(res());
    await flush();
    expect(byText('힌트').disabled).toBe(false);
  });

  test('stuck on a new question hides the stale hint', async () => {
    send.mockResolvedValue(res({ transcript: "I don't know", stuck: true, newQuestion: true }));
    await renderHomeMode(root(), deps, { kind: 'roleplay', scenario });
    byText('힌트').click();
    await talk();
    expect(q<HTMLElement>('.hintbox').hidden).toBe(true);
  });

  test('only the last 6 free-talk topics are avoided', async () => {
    let k = 0;
    const seen: string[][] = [];
    deps.pickFree = (_i, recent) => {
      seen.push(recent);
      k++;
      return { area: 'daily', topicKo: `주제 ${k}`, topic: `topic ${k}`, openingLine: 'Q?', hints: { keyword: 'a', phrase: 'b', starter: 'c', example: 'd' } };
    };
    for (let i = 0; i < 9; i++) await renderHomeMode(root(), deps, { kind: 'free', scenario: null });
    expect(seen[8]).toEqual(['topic 3', 'topic 4', 'topic 5', 'topic 6', 'topic 7', 'topic 8']);
  });
});
