import 'fake-indexeddb/auto';
import { openDb } from '../src/store/db';
import { DEFAULT_PROFILE, loadProfile, profileForPrompt, saveProfile } from '../src/profile';

let n = 0;
const fresh = () => openDb(`profile-${++n}`);

test('loadProfile returns DEFAULT_PROFILE when nothing saved', async () => {
  expect(await loadProfile(await fresh())).toEqual(DEFAULT_PROFILE);
});

test('loadProfile fills empty fields with defaults', async () => {
  const db = await fresh();
  await saveProfile(db, { ...DEFAULT_PROFILE, level: '중급', interests: '  ' });
  const p = await loadProfile(db);
  expect(p.level).toBe('중급');
  expect(p.interests).toBe(DEFAULT_PROFILE.interests);
});

test('profileForPrompt has 5 labelled lines and cuts each value to 200 chars', () => {
  const lines = profileForPrompt({ ...DEFAULT_PROFILE, goals: 'a'.repeat(500) }).split('\n');
  expect(lines).toHaveLength(5);
  expect(lines.map((l) => l.split(':')[0])).toEqual([
    'Speaking level', 'Needs English for', 'Goals', 'Often gets stuck when', 'Interests',
  ]);
  expect(lines[2]).toBe(`Goals: ${'a'.repeat(200)}`);
});
