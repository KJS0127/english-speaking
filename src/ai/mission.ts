import { goalCountRange, DIFFICULTY_DESC, type Mission } from '../missions';
import type { Scenario } from '../scenarios';
import { BadResponseError } from './errors';
import { callGemini } from './gemini';

const MISSION_SCHEMA = {
  type: 'object',
  properties: {
    titleKo: { type: 'string', description: 'Short Korean title of this mission.' },
    goals: { type: 'array', items: { type: 'string' }, description: 'Concrete goals in Korean, each one sentence.' },
    situationEn: { type: 'string', description: 'English setting/twist for the role-play partner.' },
    openingLine: { type: 'string', description: "The partner's first line in English." },
    openingHints: {
      type: 'object',
      description: "Four staged hints for answering openingLine, from weakest to strongest.",
      properties: {
        keyword: { type: 'string', description: '1-3 English keywords for the answer.' },
        phrase: { type: 'string', description: 'A short English phrase the learner can use.' },
        starter: { type: 'string', description: 'The start of an English sentence answering openingLine.' },
        example: { type: 'string', description: 'One short, easy English sentence answering openingLine.' },
      },
      required: ['keyword', 'phrase', 'starter', 'example'],
    },
  },
  required: ['titleKo', 'goals', 'situationEn', 'openingLine', 'openingHints'],
} as const;

export function buildMissionBody(scenario: Scenario, difficulty: number, recentTitles: string[]): object {
  const [min, max] = goalCountRange(difficulty);
  const count = min === max ? `${min} goals` : `${min} to ${max} goals`;
  const lines = [
    'You design one speaking-practice mission for a Korean adult learning to speak English.',
    `Role-play setting: ${scenario.setupEn}`,
    `Use difficulty ${difficulty} of 5: ${DIFFICULTY_DESC[difficulty] ?? ''}`,
    `Give ${count}, written in Korean. Each goal must take several exchanges to achieve, not a single sentence: the learner has to answer the partner's follow-up questions, find something out, or solve a problem (e.g. "라테를 주문하고 직원이 묻는 사이즈와 우유 종류에 답하기", "영수증 금액이 다른 이유 알아내기").`,
    'situationEn is for the role-play partner: describe this variation, the follow-up questions the partner will ask, and hidden details the partner reveals only when the learner asks (prices, times, options).',
    difficulty >= 3
      ? 'Also include one obstacle the learner must handle (sold out, a mistake, a policy, a delay).'
      : 'Include one small, easy surprise (e.g. a simple extra question or a minor change).',
    'openingLine is the partner\'s first line in English, matching the difficulty.',
    'openingHints are four staged hints for answering openingLine: keyword (1-3 English keywords), phrase (a short English phrase), starter (the start of an English sentence), example (one short, easy English sentence that answers openingLine). Keep them simple for a beginner.',
    'Make it different from earlier missions.',
  ];
  if (recentTitles.length) lines.push(`Recent missions to avoid repeating: ${recentTitles.join(' / ')}`);
  return {
    systemInstruction: { parts: [{ text: lines.join('\n') }] },
    contents: [{ role: 'user', parts: [{ text: 'Create the mission.' }] }],
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: MISSION_SCHEMA },
  };
}

const nonEmpty = (v: unknown): v is string => typeof v === 'string' && v.trim().length > 0;

export async function generateMission(
  scenario: Scenario,
  difficulty: number,
  recentTitles: string[],
  apiKey: string,
  fetchImpl: typeof fetch = fetch,
  signal?: AbortSignal,
): Promise<Mission> {
  const raw = (await callGemini(buildMissionBody(scenario, difficulty, recentTitles), apiKey, fetchImpl, signal)) as Record<string, unknown>;
  const goals = Array.isArray(raw?.goals) ? raw.goals.filter(nonEmpty) : [];
  if (!nonEmpty(raw?.titleKo) || !nonEmpty(raw?.situationEn) || !nonEmpty(raw?.openingLine)) {
    throw new BadResponseError('mission is missing fields');
  }
  const hints = raw.openingHints as Record<string, unknown> | undefined;
  if (!hints || !nonEmpty(hints.keyword) || !nonEmpty(hints.phrase) || !nonEmpty(hints.starter) || !nonEmpty(hints.example)) {
    throw new BadResponseError('mission is missing openingHints');
  }
  if (goals.length < 1 || goals.length > 4) throw new BadResponseError(`mission has ${goals.length} goals`);
  return {
    titleKo: raw.titleKo,
    goals,
    situationEn: raw.situationEn,
    openingLine: raw.openingLine,
    openingHints: { keyword: hints.keyword, phrase: hints.phrase, starter: hints.starter, example: hints.example },
    difficulty,
    source: 'ai',
  };
}
