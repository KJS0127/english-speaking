import { loadProfile, saveProfile, type StudentProfile } from '../profile';
import type { Db } from '../store/db';
import { h, mount } from './dom';

const FIELDS: { key: keyof StudentProfile; label: string }[] = [
  { key: 'level', label: '현재 말하기 수준' },
  { key: 'needs', label: '영어가 필요한 상황' },
  { key: 'goals', label: '구체적인 목표' },
  { key: 'stuck', label: '자주 막히는 상황' },
  { key: 'interests', label: '관심 있는 대화 주제' },
];

export async function renderProfile(root: HTMLElement, db: Db): Promise<void> {
  const profile = await loadProfile(db);
  const status = h('p', { className: 'status', role: 'status' });

  const inputs = FIELDS.map(({ key, label }) => {
    const ta = h('textarea', { name: key, rows: 3 });
    ta.value = profile[key];
    return { key, label, ta };
  });

  const form = h(
    'form',
    {
      onsubmit: async (e: Event) => {
        e.preventDefault();
        const next = { ...profile };
        for (const { key, ta } of inputs) next[key] = ta.value.trim();
        await saveProfile(db, next);
        status.textContent = '저장했어요.';
      },
    },
    h('p', { className: 'hint' }, '코치가 내 수준과 목표에 맞춰 대화하도록 알려 주세요.'),
    ...inputs.map(({ label, ta }) => h('label', {}, label, ta)),
    h('button', { type: 'submit', className: 'primary' }, '저장'),
  );

  mount(root, h('header', {}, h('a', { href: '#/', className: 'back' }, '← 홈'), h('h1', {}, '프로필')), form, status);
}
