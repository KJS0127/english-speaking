import 'fake-indexeddb/auto';
import { openDb } from '../../src/store/db';
import { renderSettings, PRIVACY_NOTICE } from '../../src/ui/settings';
import { renderHome } from '../../src/ui/home';
import { renderPick } from '../../src/ui/pick';
import { parseRoute, routeToHash } from '../../src/ui/router';
import { SCENARIOS } from '../../src/scenarios';

let n = 0;
const fresh = () => openDb(`ui-${++n}`);
const flush = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
  location.hash = '';
});
const root = () => document.getElementById('root')!;

test('routes round-trip through the hash', () => {
  for (const r of [
    { name: 'home' }, { name: 'settings' }, { name: 'profile' }, { name: 'homeMode', kind: 'roleplay', scenarioId: 'cafe-order' },
    { name: 'carMode', kind: 'roleplay', scenarioId: 'hotel-checkin' }, { name: 'homeMode', kind: 'free' }, { name: 'carMode', kind: 'free' },
    { name: 'homeMode', kind: 'roleplay' }, { name: 'pick', kind: 'roleplay' },
    { name: 'review' }, { name: 'review', sessionId: 'abc' },
  ] as const) {
    expect(parseRoute(routeToHash(r))).toEqual(r);
  }
  expect(parseRoute('#/garbage')).toEqual({ name: 'home' });
  expect(parseRoute('')).toEqual({ name: 'home' });
});

test('parses new home/car routes for free and roleplay', () => {
  expect(parseRoute('#/home/free')).toEqual({ name: 'homeMode', kind: 'free' });
  expect(parseRoute('#/car/free')).toEqual({ name: 'carMode', kind: 'free' });
  expect(parseRoute('#/home/roleplay/cafe-order')).toEqual({ name: 'homeMode', kind: 'roleplay', scenarioId: 'cafe-order' });
  expect(parseRoute('#/car/roleplay/cafe-order')).toEqual({ name: 'carMode', kind: 'roleplay', scenarioId: 'cafe-order' });
  expect(parseRoute('#/pick/roleplay')).toEqual({ name: 'pick', kind: 'roleplay' });
});

test('legacy free-talk links open free talk', () => {
  expect(parseRoute('#/home/free-talk')).toEqual({ name: 'homeMode', kind: 'free' });
  expect(parseRoute('#/car/free-talk')).toEqual({ name: 'carMode', kind: 'free' });
});

test('old #/home/<id> opens role-play', () => {
  expect(parseRoute('#/home/cafe-order')).toEqual({ name: 'homeMode', kind: 'roleplay', scenarioId: 'cafe-order' });
  expect(parseRoute('#/car/cafe-order')).toEqual({ name: 'carMode', kind: 'roleplay', scenarioId: 'cafe-order' });
});

test('settings saves trimmed api key', async () => {
  const db = await fresh();
  await renderSettings(root(), db);
  const input = root().querySelector<HTMLInputElement>('input[name="apiKey"]')!;
  input.value = '  KEY  ';
  root().querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await flush();
  expect(await db.getSetting('apiKey')).toBe('KEY');
});

test('settings saves speech rate', async () => {
  const db = await fresh();
  await renderSettings(root(), db);
  const rate = root().querySelector<HTMLInputElement>('input[name="ttsRate"]')!;
  rate.value = '0.8';
  root().querySelector<HTMLInputElement>('input[name="apiKey"]')!.value = 'K';
  root().querySelector<HTMLFormElement>('form')!.dispatchEvent(new Event('submit', { cancelable: true }));
  await flush();
  expect(await db.getSetting('ttsRate')).toBe(0.8);
});

test('settings shows free-tier privacy notice', async () => {
  await renderSettings(root(), await fresh());
  expect(PRIVACY_NOTICE).toBe('Gemini 무료 등급은 입력 내용이 구글 서비스 개선에 쓰일 수 있어요. 개인정보는 말하지 마세요.');
  expect(root().textContent).toContain(PRIVACY_NOTICE);
});

test('settings shows enhanced voice download guide', async () => {
  await renderSettings(root(), await fresh());
  expect(root().textContent).toContain('설정 → 손쉬운 사용 → 읽기 및 말하기 → 음성');
});

test('settings shows backup export and import controls', async () => {
  await renderSettings(root(), await fresh());
  expect(root().querySelector('[data-action="export"]')).not.toBeNull();
  expect(root().querySelector('input[type="file"][name="import"]')).not.toBeNull();
});

test('invalid backup import shows message and keeps data', async () => {
  const db = await fresh();
  await db.startSession({ id: 'keep', scenarioId: 'x', mode: 'home', startedAt: 1 });
  await renderSettings(root(), db);
  const file = new File(['not json'], 'b.json', { type: 'application/json' });
  const input = root().querySelector<HTMLInputElement>('input[name="import"]')!;
  Object.defineProperty(input, 'files', { value: [file] });
  input.dispatchEvent(new Event('change'));
  await flush();
  await flush();
  expect(root().textContent).toContain('백업 파일을 읽을 수 없어요. 기존 기록은 그대로예요.');
  expect((await db.listSessions()).map((s) => s.id)).toEqual(['keep']);
});

test('home redirects to settings when api key missing', async () => {
  await renderHome(root(), await fresh());
  expect(location.hash).toBe('#/settings');
});

test('home shows 프리토킹 and 롤플레이 cards and a 프로필 link', async () => {
  const db = await fresh();
  await db.setSetting('apiKey', 'K');
  await renderHome(root(), db);
  expect(root().querySelector('h1')!.textContent).toBe('영어 말하기 코치');
  const free = root().querySelector<HTMLElement>('[data-mode="free"]')!;
  expect(free.textContent).toContain('프리토킹');
  expect(free.textContent).toContain('관심 주제로 대화해요');
  expect(free.querySelector('a[href="#/home/free"]')!.textContent).toBe('집에서 연습');
  expect(free.querySelector('a[href="#/car/free"]')!.textContent).toBe('차에서 연습');
  const role = root().querySelector<HTMLElement>('[data-mode="roleplay"]')!;
  expect(role.textContent).toContain('롤플레이');
  expect(role.textContent).toContain('상황을 골라 연기해요');
  expect(role.querySelector('a[href="#/pick/roleplay"]')!.textContent).toBe('상황 고르기');
  expect(root().querySelector('a[href="#/review"]')!.textContent).toBe('복습');
  expect(root().querySelector('a[href="#/profile"]')!.textContent).toBe('프로필');
  expect(root().querySelector('a[href="#/settings"]')!.textContent).toBe('설정');
});

test('pick page lists scenarios by category with level badges and no 자유 대화', async () => {
  const db = await fresh();
  await db.saveProgress({ scenarioId: 'cafe-order', level: 3, failStreak: 0, recentMissions: [] });
  await renderPick(root(), db);
  const text = root().textContent!;
  for (const label of ['일상', '여행', '비즈니스']) expect(text).toContain(label);
  for (const s of SCENARIOS) expect(text).toContain(s.titleKo);
  expect(text).not.toContain('자유 대화');
  const cafe = root().querySelector<HTMLElement>('[data-scenario="cafe-order"]')!;
  expect(cafe.querySelector('a[href="#/home/roleplay/cafe-order"]')!.textContent).toBe('집에서 연습');
  expect(cafe.querySelector('a[href="#/car/roleplay/cafe-order"]')!.textContent).toBe('차에서 연습');
  expect(cafe.querySelector('.badge')!.textContent).toBe('3단계');
  expect(root().querySelector('[data-scenario="hotel-checkin"] .badge')!.textContent).toBe('1단계');
});
