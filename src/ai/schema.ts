import { BadResponseError } from './errors';

export type Command = 'none' | 'repeat' | 'slower' | 'korean' | 'hint' | 'next' | 'stop' | 'goal' | 'otherScenario';
export const COMMANDS: readonly Command[] = ['none', 'repeat', 'slower', 'korean', 'hint', 'next', 'stop', 'goal', 'otherScenario'];

export type ConversationKind = 'free' | 'roleplay';

export interface Correction {
  original: string;
  better: string;
  why: string; // Korean
  major: boolean; // true only if the error blocks the meaning
}

// Four staged hints for answering the current aiLine question.
export interface Hints {
  keyword: string;
  phrase: string;
  starter: string;
  example: string;
}

export interface TurnResult {
  transcript: string;
  command: Command;
  aiLine: string;
  aiLineKo: string;
  hints: Hints;
  sentenceCount: number;
  stuck: boolean;
  newQuestion: boolean;
  newTopic: boolean;
  topic: string;
  correction: Correction | null;
  pronunciation: string | null; // Korean explanation
  goalsDone: number[]; // 1-based goal numbers newly achieved this turn
}

// Gemini responseJsonSchema (JSON Schema subset; nullable = type array with 'null')
export const RESPONSE_SCHEMA = {
  type: 'object',
  properties: {
    transcript: { type: 'string', description: 'Exactly what the learner said (verbatim, may be empty).' },
    command: { type: 'string', enum: [...COMMANDS] },
    aiLine: { type: 'string', description: 'Your next line, in English.' },
    aiLineKo: { type: 'string', description: 'Korean meaning of aiLine.' },
    hints: {
      type: 'object',
      description: 'Four staged hints for answering the question in aiLine, from weakest to strongest.',
      properties: {
        keyword: { type: 'string', description: '1-3 key words the answer needs.' },
        phrase: { type: 'string', description: 'A short useful phrase.' },
        starter: { type: 'string', description: 'The beginning of a sentence the learner can finish.' },
        example: { type: 'string', description: 'One short, easy example sentence answering the question.' },
      },
      required: ['keyword', 'phrase', 'starter', 'example'],
    },
    sentenceCount: { type: 'integer', description: 'Number of English sentences the learner said this turn (0 if none or only a command).' },
    stuck: { type: 'boolean', description: 'True if the learner was silent, said they do not know, or could not answer the question.' },
    newQuestion: { type: 'boolean', description: 'True if aiLine starts a new question; false for a follow-up question on the same answer. If the learner was stuck and you repeat or rephrase the same question, false.' },
    newTopic: { type: 'boolean', description: 'True if aiLine moves the conversation to a different topic.' },
    topic: { type: 'string', description: 'Short English label of the current topic.' },
    correction: {
      type: ['object', 'null'],
      properties: {
        original: { type: 'string' },
        better: { type: 'string' },
        why: { type: 'string', description: 'Short reason in Korean.' },
        major: { type: 'boolean', description: 'True only if the error blocks the meaning.' },
      },
      required: ['original', 'better', 'why', 'major'],
    },
    pronunciation: { type: ['string', 'null'], description: 'Short pronunciation tip in Korean, or null.' },
    goalsDone: { type: 'array', items: { type: 'integer' }, description: 'Goal numbers newly achieved in this turn.' },
  },
  required: [
    'transcript', 'command', 'aiLine', 'aiLineKo', 'hints', 'sentenceCount', 'stuck', 'newQuestion', 'newTopic', 'topic',
    'correction', 'pronunciation', 'goalsDone',
  ],
} as const;

const str = (v: unknown): string => (typeof v === 'string' ? v : '');
const bool = (v: unknown): boolean => v === true;

function parseHints(v: unknown): Hints {
  const h = v && typeof v === 'object' ? (v as Record<string, unknown>) : {};
  return { keyword: str(h.keyword), phrase: str(h.phrase), starter: str(h.starter), example: str(h.example) };
}

export function parseTurnResult(raw: unknown): TurnResult {
  if (!raw || typeof raw !== 'object') throw new BadResponseError('response is not an object');
  const r = raw as Record<string, unknown>;
  if (typeof r.aiLine !== 'string' || !r.aiLine.trim()) throw new BadResponseError('missing aiLine');
  const command = COMMANDS.includes(r.command as Command) ? (r.command as Command) : 'none';
  let correction: Correction | null = null;
  const c = r.correction as Record<string, unknown> | null | undefined;
  if (c && typeof c === 'object' && typeof c.better === 'string' && typeof c.original === 'string' && c.better.trim()) {
    correction = { original: c.original, better: c.better, why: str(c.why), major: bool(c.major) };
  }
  return {
    transcript: str(r.transcript),
    command,
    aiLine: r.aiLine,
    aiLineKo: str(r.aiLineKo),
    hints: parseHints(r.hints),
    sentenceCount: Number.isInteger(r.sentenceCount) && (r.sentenceCount as number) >= 0 ? (r.sentenceCount as number) : 0,
    stuck: bool(r.stuck),
    newQuestion: bool(r.newQuestion),
    newTopic: bool(r.newTopic),
    topic: str(r.topic),
    correction,
    pronunciation: typeof r.pronunciation === 'string' && r.pronunciation.trim() ? r.pronunciation : null,
    goalsDone: Array.isArray(r.goalsDone)
      ? [...new Set(r.goalsDone.filter((n): n is number => Number.isInteger(n) && (n as number) > 0))]
      : [],
  };
}
