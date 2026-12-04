import type { Hints, TurnResult } from '../ai/schema';
import type { TurnRec } from '../store/db';

export type HintKind = 'keyword' | 'phrase' | 'starter' | 'example' | 'tryAgain';
export interface CoachState { hints: Hints; step: number; fails: number; sentences: number }

export const MAX_KEY_CORRECTIONS = 2;

// Stored as TurnRec.hintLevel: the strongest hint used before a turn (1-4, 0 = none).
export const HINT_LEVEL: Record<HintKind, number> = { keyword: 1, phrase: 2, starter: 3, example: 4, tryAgain: 4 };

const LADDER = ['keyword', 'phrase', 'starter'] as const;
const LAST_STEP = LADDER.length;
const FAILS_FOR_EXAMPLE = 2;

export function startQuestion(hints: Hints): CoachState {
  return { hints, step: 0, fails: 0, sentences: 0 };
}

export function nextHint(s: CoachState): { state: CoachState; kind: HintKind; text: string } {
  for (let i = s.step; i < LADDER.length; i++) {
    const kind = LADDER[i];
    const text = s.hints[kind];
    if (text) return { state: { ...s, step: i + 1 }, kind, text };
  }
  const state = { ...s, step: LAST_STEP };
  if (s.fails >= FAILS_FOR_EXAMPLE && s.hints.example) return { state, kind: 'example', text: s.hints.example };
  return { state, kind: 'tryAgain', text: s.hints.starter };
}

export function afterTurn(
  s: CoachState,
  r: Pick<TurnResult, 'hints' | 'stuck' | 'newQuestion' | 'newTopic' | 'sentenceCount'>,
): CoachState {
  let { step, fails, sentences } = s;
  if (r.stuck) fails += 1;
  if (r.newQuestion || !r.stuck) { step = 0; fails = 0; } // an answered turn gets a fresh hint ladder
  if (r.newTopic) sentences = 0;
  else if (!r.stuck) sentences += r.sentenceCount;
  return { hints: r.hints, step, fails, sentences };
}

export function countFail(s: CoachState): CoachState {
  return { ...s, fails: s.fails + 1 };
}

// Stored corrections from before `major` existed are treated as minor.
export function keyCorrections(turns: TurnRec[]): TurnRec[] {
  return turns.filter((t) => t.correction?.major === true).slice(0, MAX_KEY_CORRECTIONS);
}
