import type { Hints } from './ai/schema';

export type FreeArea = 'travel' | 'business' | 'daily' | 'family';

export interface FreeOpening {
  area: FreeArea;
  topicKo: string; // short Korean title shown to the learner
  topic: string; // short English topic label
  openingLine: string; // one short question
  hints: Hints; // four staged hints for answering openingLine
}

export const FREE_OPENINGS: FreeOpening[] = [
  // travel
  { area: 'travel', topicKo: '기억에 남는 여행', topic: 'memorable trip',
    openingLine: 'Where was the best trip you ever took?',
    hints: { keyword: 'trip, best', phrase: 'The best trip was…', starter: 'The best trip I ever took was to…', example: 'The best trip I ever took was to Jeju Island.' } },
  { area: 'travel', topicKo: '가고 싶은 여행지', topic: 'dream destination',
    openingLine: 'If you could go anywhere, where would you go?',
    hints: { keyword: 'want to go', phrase: 'I want to go to…', starter: 'I would like to visit…', example: 'I would like to visit Italy.' } },
  { area: 'travel', topicKo: '여행 준비', topic: 'packing for a trip',
    openingLine: 'What do you always pack when you travel?',
    hints: { keyword: 'pack, always', phrase: 'I always bring…', starter: 'When I travel, I always pack…', example: 'When I travel, I always pack a camera.' } },
  // business
  { area: 'business', topicKo: '내가 하는 일', topic: 'my job',
    openingLine: 'What do you do for work?',
    hints: { keyword: 'work, company', phrase: 'I work for…', starter: 'I work as a…', example: 'I work as a manager at a small company.' } },
  { area: 'business', topicKo: '바쁜 하루 일과', topic: 'workday routine',
    openingLine: 'What is a typical day at work like for you?',
    hints: { keyword: 'morning, meeting', phrase: 'I usually start with…', starter: 'On a typical day, I…', example: 'On a typical day, I have two meetings.' } },
  { area: 'business', topicKo: '일에서 가장 어려운 점', topic: 'work challenges',
    openingLine: 'What is the hardest part of your job?',
    hints: { keyword: 'hard, deadline', phrase: 'The hardest part is…', starter: 'The hardest part of my job is…', example: 'The hardest part of my job is tight deadlines.' } },
  // daily
  { area: 'daily', topicKo: '주말 보내기', topic: 'weekend plans',
    openingLine: 'What do you usually do on weekends?',
    hints: { keyword: 'weekend, relax', phrase: 'I usually…', starter: 'On weekends, I like to…', example: 'On weekends, I like to walk in the park.' } },
  { area: 'daily', topicKo: '좋아하는 음식', topic: 'favorite food',
    openingLine: 'What is your favorite food?',
    hints: { keyword: 'favorite, food', phrase: 'I really like…', starter: 'My favorite food is…', example: 'My favorite food is kimchi stew.' } },
  { area: 'daily', topicKo: '취미 이야기', topic: 'hobbies',
    openingLine: 'What do you do in your free time?',
    hints: { keyword: 'hobby, free time', phrase: 'I enjoy…', starter: 'In my free time, I…', example: 'In my free time, I watch movies.' } },
  // family
  { area: 'family', topicKo: '우리 가족 소개', topic: 'my family',
    openingLine: 'Can you tell me about your family?',
    hints: { keyword: 'family, members', phrase: 'There are … people…', starter: 'There are four people in my family…', example: 'There are four people in my family.' } },
  { area: 'family', topicKo: '가족과 보내는 시간', topic: 'family time',
    openingLine: 'What do you like to do with your family?',
    hints: { keyword: 'together, dinner', phrase: 'We like to…', starter: 'With my family, I like to…', example: 'With my family, I like to eat dinner together.' } },
  { area: 'family', topicKo: '어린 시절 추억', topic: 'childhood memories',
    openingLine: 'What is a happy memory from your childhood?',
    hints: { keyword: 'child, summer', phrase: 'I remember…', starter: 'When I was a child, I…', example: 'When I was a child, I played at the beach every summer.' } },
];

const AREA_PATTERNS: [FreeArea, RegExp][] = [
  ['travel', /여행|travel/i],
  ['business', /비즈니스|회사|업무|일|business|work/i],
  ['daily', /일상|daily/i],
  ['family', /가족|family/i],
];

export function pickFreeOpening(interests: string, recentTopics: string[], rand: () => number = Math.random): FreeOpening {
  // '일상' contains '일', so drop it before testing the business pattern.
  const areas = AREA_PATTERNS.filter(([a, re]) => re.test(a === 'business' ? interests.replace(/일상/g, '') : interests)).map(([a]) => a);
  const inArea = areas.length ? FREE_OPENINGS.filter((o) => areas.includes(o.area)) : FREE_OPENINGS;
  const fresh = inArea.filter((o) => !recentTopics.includes(o.topic));
  const pool = fresh.length ? fresh : inArea;
  return pool[Math.min(pool.length - 1, Math.floor(rand() * pool.length))];
}
