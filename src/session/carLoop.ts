import { CONFIG } from '../config';
import { encodeWav } from '../audio/wav';
import type { SpeakOpts } from '../audio/speaker';
import { AuthError, BadResponseError, FatalApiError, NetworkError, QuotaError, RateLimitError } from '../ai/errors';
import type { HistoryItem, TurnRequest } from '../ai/prompt';
import type { ConversationKind, Hints, TurnResult } from '../ai/schema';
import { pickFreeOpening, type FreeOpening } from '../freeTalk';
import { minExchanges, type Mission } from '../missions';
import { profileForPrompt, type StudentProfile } from '../profile';
import { nextScenario, type Scenario } from '../scenarios';
import type { Db } from '../store/db';
import { HINT_LEVEL, afterTurn, countFail, nextHint, startQuestion, type CoachState, type HintKind } from './coach';
import { MAX_LEVEL, MIN_LEVEL, type LevelChange, type Outcome } from './difficulty';
import { EN_RETRY, KO } from './phrases';

export interface LoopDeps {
  /** Resolves with one utterance, or 'idle' after idleMs of silence (idleMs 0 = never). The mic is stopped when it resolves. */
  listen(opts: { signal: AbortSignal; idleMs: number }): Promise<Float32Array | 'idle'>;
  send(req: TurnRequest, signal: AbortSignal): Promise<TurnResult>;
  speak(text: string, opts: SpeakOpts): Promise<void>;
  startMission(scenario: Scenario, signal: AbortSignal): Promise<Mission>;
  finishMission(scenarioId: string, o: Outcome): Promise<LevelChange>;
  db: Pick<Db, 'addTurn' | 'endSession' | 'startSession' | 'updateSession'>;
  now(): number;
  sleep(ms: number): Promise<void>;
  newId(): string;
}

/**
 * Conversation state kept across pause/resume. One role-play mission or one free-talk topic = one saved session.
 */
export interface LoopState {
  kind: ConversationKind;
  scenario: Scenario | null; // null in free talk
  rate: number;
  mission: Mission | null;
  topic: FreeOpening | null; // free talk: the opening of the current topic
  sessionId: string | null;
  history: HistoryItem[];
  last: { aiLine: string; aiLineKo: string };
  idx: number;
  achieved: number[];
  userTurns: number;
  corrections: number;
  introduced: boolean; // goals (or free-talk intro) + opening line were fully spoken
  coach: CoachState;
  topicLabel: string; // current English topic sent with each request
  hintLevel: number; // strongest hint used since the last saved turn (0 = none)
  recentTopics: string[]; // English topics of recent free-talk openings, newest last
}

const EMPTY_HINTS: Hints = { keyword: '', phrase: '', starter: '', example: '' };
const MAX_RECENT_TOPICS = 6;

export function createLoopState(kind: ConversationKind, scenario: Scenario | null, rate: number): LoopState {
  return {
    kind, scenario: kind === 'free' ? null : scenario, rate, mission: null, topic: null, sessionId: null, history: [],
    last: { aiLine: '', aiLineKo: '' }, idx: 0, achieved: [], userTurns: 0, corrections: 0, introduced: false,
    coach: startQuestion(EMPTY_HINTS), topicLabel: '', hintLevel: 0, recentTopics: [],
  };
}

export interface LoopCtx {
  kind: ConversationKind;
  scenario: Scenario | null; // null in free talk
  profile: StudentProfile;
  weakPhrases: { original: string; better: string }[];
  rate?: number;
  state?: LoopState;
  pickFree?: (interests: string, recent: string[]) => FreeOpening;
}

export type LoopEnd = 'stopped' | 'quota' | 'auth' | 'error' | 'paused';

class Paused extends Error {}
class TooManyBad extends Error {}

const numbered = (goals: string[], which: number[]) => which.map((n) => `${n}번, ${goals[n - 1]}.`).join(' ');

const HINT_KO: Record<HintKind, string> = {
  keyword: KO.hintKeyword,
  phrase: KO.hintPhrase,
  starter: KO.hintStarter,
  example: KO.hintExample,
  tryAgain: KO.hintTryAgain,
};

/**
 * Ends the current session. When `evaluate` is true the difficulty rules run for a role-play mission
 * (free talk has no difficulty). Safe to call when nothing is active.
 */
async function closeMission(
  deps: Pick<LoopDeps, 'finishMission' | 'db' | 'now'>,
  st: LoopState,
  evaluateIt: boolean,
  achieved: boolean,
): Promise<LevelChange> {
  const { mission, sessionId } = st;
  st.mission = null;
  st.topic = null;
  st.sessionId = null;
  if (!sessionId) return null;
  if (!mission || !st.scenario) {
    await deps.db.endSession(sessionId, deps.now());
    return null;
  }
  // all goals done counts as achieved even if we were interrupted before congratulating
  achieved = achieved || st.achieved.length >= mission.goals.length;
  let change: LevelChange = null;
  if (achieved) await deps.db.updateSession(sessionId, { achieved: true });
  if (evaluateIt) {
    change = await deps.finishMission(st.scenario.id, { achieved, userTurns: st.userTurns, corrections: st.corrections });
  }
  await deps.db.endSession(sessionId, deps.now());
  return change;
}

/** Used by the car screen's quit button: closes the session in progress (a role-play mission is evaluated). */
export async function closeMissionForQuit(deps: Pick<LoopDeps, 'finishMission' | 'db' | 'now'>, st: LoopState): Promise<LevelChange> {
  return closeMission(deps, st, true, false);
}

export async function runCarLoop(deps: LoopDeps, ctx: LoopCtx, signal: AbortSignal): Promise<LoopEnd> {
  const st = ctx.state ?? createLoopState(ctx.kind, ctx.scenario, ctx.rate ?? CONFIG.ttsRate.normal);
  const isFree = st.kind === 'free';
  const profileText = profileForPrompt(ctx.profile);
  let badInRow = 0;

  const check = () => {
    if (signal.aborted) throw new Paused();
  };
  const en = async (text: string) => {
    check();
    await deps.speak(text, { lang: 'en-US', rate: st.rate });
  };
  const ko = async (text: string) => {
    check();
    await deps.speak(text, { lang: 'ko-KR', rate: CONFIG.ttsRate.normal });
  };
  /** Ends the loop: abnormal endings close the session without evaluating difficulty. */
  const end = async (reason: Exclude<LoopEnd, 'paused'>, phrase: string): Promise<LoopEnd> => {
    try {
      await deps.speak(phrase, { lang: 'ko-KR', rate: CONFIG.ttsRate.normal });
    } finally {
      await closeMission(deps, st, false, false);
    }
    return reason;
  };
  const announce = async (change: LevelChange, from: number) => {
    if (change === 'up') await ko(KO.levelUp(Math.min(MAX_LEVEL, from + 1)));
    if (change === 'down') await ko(KO.levelDown(Math.max(MIN_LEVEL, from - 1)));
  };
  /** Resets the per-session conversation state for a new opening line. */
  const resetFor = (sessionId: string, openingLine: string, hints: Hints, topicLabel: string) => {
    Object.assign(st, {
      sessionId, idx: 0, achieved: [], userTurns: 0, corrections: 0, introduced: false,
      history: [{ role: 'ai', text: openingLine }],
      last: { aiLine: openingLine, aiLineKo: '' },
      coach: startQuestion(hints), topicLabel, hintLevel: 0,
    });
  };
  const beginMission = async () => {
    const scenario = st.scenario!;
    const mission = await deps.startMission(scenario, signal);
    check();
    const sessionId = deps.newId();
    await deps.db.startSession({
      id: sessionId, scenarioId: scenario.id, mode: 'car', startedAt: deps.now(), kind: 'roleplay',
      missionTitle: mission.titleKo, goals: mission.goals, difficulty: mission.difficulty,
    });
    st.mission = mission;
    resetFor(sessionId, mission.openingLine, mission.openingHints, '');
    await introduce();
  };
  const beginFreeTopic = async () => {
    const topic = (ctx.pickFree ?? pickFreeOpening)(ctx.profile.interests, st.recentTopics.slice());
    st.recentTopics = [...st.recentTopics, topic.topic].slice(-MAX_RECENT_TOPICS);
    const sessionId = deps.newId();
    await deps.db.startSession({
      id: sessionId, scenarioId: 'free', mode: 'car', startedAt: deps.now(), kind: 'free', missionTitle: topic.topicKo,
    });
    st.topic = topic;
    resetFor(sessionId, topic.openingLine, topic.hints, topic.topic);
    await introduce();
  };
  /**
   * Speaks the goals (role-play) or, for the first free-talk topic only, the free-talk intro, then the opening line.
   * Replayed on resume if it was interrupted. Later topics follow KO.newTopic, so they get only the opening line.
   */
  const introduce = async () => {
    if (st.kind === 'free') {
      const t = st.topic!;
      if (st.recentTopics.length <= 1) await ko(KO.freeIntro); // recentTopics holds 1 entry only during the first topic
      await en(t.openingLine);
    } else {
      const m = st.mission!;
      await ko(`${KO.goalIntro} ${numbered(m.goals, m.goals.map((_, i) => i + 1))}`);
      await en(m.openingLine);
    }
    st.introduced = true;
  };
  /** Closes the current session (a role-play mission is evaluated) and announces any level change. */
  const finishAndAnnounce = async (achieved: boolean) => {
    const from = st.mission?.difficulty ?? 1;
    const change = await closeMission(deps, st, true, achieved);
    await announce(change, from);
  };
  const speakHint = async () => {
    const hint = nextHint(st.coach);
    st.coach = hint.state;
    if (!hint.text) {
      // the reply had no hint text for this step: repeat the question instead
      await en(st.last.aiLine);
      return;
    }
    st.hintLevel = Math.max(st.hintLevel, HINT_LEVEL[hint.kind]);
    await ko(HINT_KO[hint.kind]);
    await en(hint.text);
  };

  // Sends one utterance; retries network errors (announced once) and rate limits (silently, capped).
  const sendWithRetry = async (req: TurnRequest): Promise<TurnResult> => {
    let netAttempt = 0;
    let rateAttempt = 0;
    let offline = false;
    const delays = CONFIG.retryDelaysMs;
    for (;;) {
      check();
      try {
        const r = await deps.send(req, signal);
        if (offline) await ko(KO.online);
        return r;
      } catch (e) {
        check();
        if (e instanceof RateLimitError) {
          if (rateAttempt >= CONFIG.maxRateLimitRetries) throw new QuotaError('rate limit did not clear');
          rateAttempt++;
          await deps.sleep(e.retryAfterMs ?? delays[delays.length - 1]);
          continue;
        }
        if (!(e instanceof NetworkError)) throw e;
        if (!offline) {
          offline = true;
          await ko(KO.offline);
        }
        await deps.sleep(delays[Math.min(netAttempt, delays.length - 1)]);
        netAttempt++;
      }
    }
  };

  /** Role-play: all goals done and the minimum number of exchanges reached. Free talk never completes. */
  const missionComplete = () =>
    !!st.mission &&
    st.achieved.length >= st.mission.goals.length &&
    st.userTurns >= minExchanges(st.mission.difficulty);

  try {
    let idleSpoken = false;
    for (;;) {
      check();
      if (!st.sessionId) await (isFree ? beginFreeTopic() : beginMission());
      else if (!st.introduced) await introduce();
      const mission = st.mission;
      if (missionComplete()) {
        // resumed after the mission was complete but before we congratulated
        await ko(KO.goalAll);
        await finishAndAnnounce(true);
        continue;
      }
      const heard = await deps.listen({ signal, idleMs: idleSpoken ? 0 : CONFIG.idlePromptMs });
      check();
      if (heard === 'idle') {
        st.coach = countFail(st.coach); // no answer in time is a failed try (spec 15.2)
        if (!idleSpoken) {
          idleSpoken = true;
          await ko(KO.idle);
        }
        continue;
      }
      const req: TurnRequest = {
        kind: st.kind,
        scenario: st.scenario,
        mode: 'car',
        profile: profileText,
        history: st.history.slice(),
        weakPhrases: ctx.weakPhrases,
        audioWav: encodeWav(heard, CONFIG.sampleRate),
        topic: st.topicLabel,
        ...(st.kind === 'free' ? { topicSentences: st.coach.sentences } : {}),
        ...(mission ? { mission, achieved: st.achieved.slice(), exchanges: st.userTurns } : {}),
      };

      let r: TurnResult;
      try {
        r = await sendWithRetry(req);
        badInRow = 0;
      } catch (e) {
        if (e instanceof BadResponseError) {
          badInRow++;
          if (badInRow >= CONFIG.maxConsecutiveBadResponses) throw new TooManyBad();
          await en(EN_RETRY);
          continue;
        }
        throw e;
      }

      switch (r.command) {
        case 'repeat':
          await en(st.last.aiLine);
          continue;
        case 'slower':
          st.rate = CONFIG.ttsRate.slow;
          await en(st.last.aiLine);
          continue;
        case 'korean':
          if (st.last.aiLineKo) await ko(st.last.aiLineKo);
          else await en(st.last.aiLine);
          continue;
        case 'hint':
          await speakHint();
          continue;
        case 'goal': {
          if (!mission) {
            await ko(KO.noGoalsFree);
            continue;
          }
          const left = mission.goals.map((_, i) => i + 1).filter((n) => !st.achieved.includes(n));
          await ko(`${KO.goalsLeft} ${numbered(mission.goals, left)}`);
          continue;
        }
        case 'next':
          await ko(isFree ? KO.newTopic : KO.newMission);
          await finishAndAnnounce(false);
          continue; // a new mission (or free-talk topic) starts at the top of the loop
        case 'otherScenario':
          await ko(isFree ? KO.newTopic : KO.otherScenario);
          await finishAndAnnounce(false);
          if (st.scenario) st.scenario = nextScenario(st.scenario);
          continue;
        case 'stop':
          await finishAndAnnounce(false);
          await ko(KO.stop);
          return 'stopped';
      }

      if (!r.transcript.trim()) {
        st.coach = countFail(st.coach); // nothing usable was said: a failed try, as on the home screen
        continue;
      }
      idleSpoken = false;
      st.userTurns++;
      if (r.correction) st.corrections++;
      st.coach = afterTurn(st.coach, r);
      if (r.topic.trim()) st.topicLabel = r.topic.trim();
      st.history.push({ role: 'user', text: r.transcript }, { role: 'ai', text: r.aiLine });
      st.last = { aiLine: r.aiLine, aiLineKo: r.aiLineKo };
      const hintLevel = st.hintLevel;
      st.hintLevel = 0;
      await deps.db.addTurn({
        id: deps.newId(),
        sessionId: st.sessionId!,
        idx: st.idx++,
        at: deps.now(),
        transcript: r.transcript,
        aiLine: r.aiLine,
        correction: r.correction,
        pronunciation: r.pronunciation,
        sentenceCount: r.sentenceCount,
        stuck: r.stuck,
        hintLevel,
      });
      if (!mission) {
        await en(r.aiLine);
        continue;
      }
      const fresh = r.goalsDone.filter((n) => n <= mission.goals.length && !st.achieved.includes(n));
      st.achieved.push(...fresh);
      await en(r.aiLine);
      if (missionComplete()) {
        await ko(KO.goalAll);
        await finishAndAnnounce(true);
      } else if (fresh.length) {
        // all goals done but the role-play must run a few more exchanges (spec 8)
        await ko(st.achieved.length >= mission.goals.length ? KO.goalsDoneKeepTalking : KO.goalOne);
      }
    }
  } catch (e) {
    if (e instanceof Paused || (e instanceof DOMException && e.name === 'AbortError') || signal.aborted) return 'paused';
    if (e instanceof QuotaError) return end('quota', KO.quota);
    if (e instanceof AuthError) return end('auth', KO.auth);
    if (e instanceof FatalApiError) return end('error', KO.fatal);
    if (e instanceof TooManyBad) return end('error', KO.badRepeated);
    return end('error', KO.error);
  }
}
