import type { Db } from './store/db';

export interface StudentProfile {
  level: string;
  needs: string;
  goals: string;
  stuck: string;
  interests: string;
}

export const DEFAULT_PROFILE: StudentProfile = {
  level: '초급. 영어 문서는 자주 쓰지만 말하기는 거의 안 해 봄',
  needs: '일상, 여행, 비즈니스',
  goals: '외국인과 10분 자연스럽게 대화하기 / 해외여행에서 예상 못 한 질문에 혼자 대답하기 / 회의·통화에서 내 의견 말하기',
  stuck: '갑자기 질문을 받으면 첫 문장이 안 나옴 / 한 문장으로 끝남',
  interests: '여행, 비즈니스, 일상생활, 가족',
};

const KEYS = ['level', 'needs', 'goals', 'stuck', 'interests'] as const;
const MAX_PROMPT_VALUE = 200;

export async function loadProfile(db: Pick<Db, 'getSetting'>): Promise<StudentProfile> {
  const saved = (await db.getSetting<Partial<StudentProfile>>('profile')) ?? {};
  const out = { ...DEFAULT_PROFILE };
  for (const k of KEYS) {
    const v = saved[k];
    if (typeof v === 'string' && v.trim()) out[k] = v;
  }
  return out;
}

export async function saveProfile(db: Pick<Db, 'setSetting'>, p: StudentProfile): Promise<void> {
  await db.setSetting('profile', p);
}

export function profileForPrompt(p: StudentProfile): string {
  const v = (s: string) => s.replace(/\s+/g, ' ').trim().slice(0, MAX_PROMPT_VALUE);
  return [
    `Speaking level: ${v(p.level)}`,
    `Needs English for: ${v(p.needs)}`,
    `Goals: ${v(p.goals)}`,
    `Often gets stuck when: ${v(p.stuck)}`,
    `Interests: ${v(p.interests)}`,
  ].join('\n');
}
