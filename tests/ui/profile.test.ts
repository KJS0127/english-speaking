import 'fake-indexeddb/auto';
import { openDb } from '../../src/store/db';
import { DEFAULT_PROFILE } from '../../src/profile';
import { renderProfile } from '../../src/ui/profile';

let n = 0;
const flush = () => new Promise((r) => setTimeout(r, 20));

beforeEach(() => {
  document.body.innerHTML = '<div id="root"></div>';
});

test('shows the five fields with labels in Korean and saves edits', async () => {
  const db = await openDb(`ui-profile-${++n}`);
  const root = document.getElementById('root')!;
  await renderProfile(root, db);
  for (const label of ['현재 말하기 수준', '영어가 필요한 상황', '구체적인 목표', '자주 막히는 상황', '관심 있는 대화 주제']) {
    expect(root.textContent).toContain(label);
  }
  expect(root.querySelectorAll('textarea')).toHaveLength(5);
  const level = root.querySelector<HTMLTextAreaElement>('textarea[name="level"]')!;
  expect(level.value).toBe(DEFAULT_PROFILE.level);
  level.value = '중급';
  const save = [...root.querySelectorAll('button')].find((b) => b.textContent === '저장')!;
  save.click();
  await flush();
  expect(((await db.getSetting('profile')) as { level: string }).level).toBe('중급');
  expect(root.textContent).toContain('저장했어요');
});
