import { CONFIG } from '../config';
import type { Mic } from '../audio/mic';
import type { SpeakOpts } from '../audio/speaker';
import { encodeWav } from '../audio/wav';
import { AuthError, BadResponseError, FatalApiError, NetworkError, QuotaError, RateLimitError } from '../ai/errors';
import type { HistoryItem, TurnRequest } from '../ai/prompt';
import type { ConversationKind, TurnResult } from '../ai/schema';
import { pickFreeOpening, type FreeOpening } from '../freeTalk';
import { minExchanges, type Mission } from '../missions';
import { loadProfile, profileForPrompt } from '../profile';
import { nextScenario, type Scenario } from '../scenarios';
import { HINT_LEVEL, afterTurn, countFail, keyCorrections, nextHint, startQuestion, type CoachState, type HintKind } from '../session/coach';
import { MAX_LEVEL, MIN_LEVEL, type LevelChange, type Outcome } from '../session/difficulty';
import { KO } from '../session/phrases';
import type { Db, TurnRec } from '../store/db';
import { h, mount } from './dom';
import { navigate, routeToHash } from './router';

export interface HomeModeDeps {
  db: Db;
  mic: () => Promise<Mic>;
  send: (req: TurnRequest, apiKey: string) => Promise<TurnResult>;
  speak: (text: string, opts: SpeakOpts) => Promise<void>;
  unlock: () => void;
  stopSpeaking?: () => void;
  sleep?: (ms: number) => Promise<void>;
  startMission: (scenario: Scenario) => Promise<Mission>;
  finishMission: (scenarioId: string, o: Outcome) => Promise<LevelChange>;
  pickFree?: (interests: string, recent: string[]) => FreeOpening;
}

const HINT_LABEL: Record<HintKind, string> = {
  keyword: '핵심 단어',
  phrase: '짧은 표현',
  starter: '이렇게 시작해 보세요',
  example: '예시 문장 (그대로 읽지 말고 내 상황에 맞게 바꿔 말해 보세요)',
  tryAgain: '한 번 더 말해 보세요. 이렇게 시작해 보세요',
};

// The last English topics opened on this screen, so a new free-talk topic (re-render) avoids them.
const usedFreeTopics: string[] = [];
const MAX_USED_FREE_TOPICS = 6;

const newId = () => (crypto.randomUUID ? crypto.randomUUID() : `${Date.now()}-${Math.random()}`);

const levelChangeText = (change: LevelChange, from: number) =>
  change === 'up' ? KO.levelUp(Math.min(MAX_LEVEL, from + 1)) : change === 'down' ? KO.levelDown(Math.max(MIN_LEVEL, from - 1)) : '';

export async function renderHomeMode(
  root: HTMLElement,
  deps: HomeModeDeps,
  opts: { kind: ConversationKind; scenario: Scenario | null },
): Promise<void> {
  const isFree = opts.kind === 'free';
  if (!isFree && !opts.scenario) {
    navigate({ name: 'home' });
    return;
  }
  const scenario = isFree ? null : opts.scenario;
  const apiKey = (await deps.db.getSetting<string>('apiKey')) ?? '';
  let rate = (await deps.db.getSetting<number>('ttsRate')) ?? CONFIG.ttsRate.normal;
  const profile = await loadProfile(deps.db);
  const profileText = profileForPrompt(profile);
  const free = isFree ? (deps.pickFree ?? pickFreeOpening)(profile.interests, usedFreeTopics.slice()) : null;
  if (free) {
    usedFreeTopics.push(free.topic);
    usedFreeTopics.splice(0, usedFreeTopics.length - MAX_USED_FREE_TOPICS);
  }
  const sessionId = newId();
  const startedAt = Date.now();
  let started = false; // session is saved only once the first turn exists

  let mic: Mic | null = null;
  let mission: Mission | null = null;
  let coach: CoachState | null = null; // null until the opening question is ready
  let turnHintLevel = 0;
  let topic = free?.topic ?? '';
  let busy = true; // until the opening is ready
  let blocked = false;
  let closed = false; // session ended (and role-play evaluated)
  let listenCtrl: AbortController | null = null; // cancels listening (leaving the page)
  let finishCtrl: AbortController | null = null; // "다 말했어요": send what was said so far
  let idx = 0;
  const achieved: number[] = [];
  let userTurns = 0;
  let corrections = 0;
  const history: HistoryItem[] = [];
  const turns: TurnRec[] = [];
  let last = { aiLine: '', aiLineKo: '' };

  const say = (text: string, lang: SpeakOpts['lang'] = 'en-US') => deps.speak(text, { lang, rate });

  const goalsCard = h('section', { className: 'goals' }, h('p', { className: 'hint' }, '이번 목표를 준비하고 있어요…'));
  const topicEn = h('div', { className: 'topic-en' });
  const topicCount = h('div', { className: 'topic-count hint' });
  const topicCard = free
    ? h('section', { className: 'topic-card' },
      h('div', { className: 'goals-head' }, h('span', { className: 'goals-title' }, `💬 ${free.topicKo}`)),
      topicEn, topicCount)
    : null;
  const chat = h('div', { className: 'chat' });
  const status = h('p', { className: 'status', role: 'status' });
  const hintBox = h('div', { className: 'hintbox', hidden: true });
  const textArea = h('textarea', { rows: 2, placeholder: '먼저 영어로 써 보세요' });
  const writeFirst = h('details', { className: 'write-first' }, h('summary', {}, '먼저 써 보기'), textArea);
  const micBtn = h('button', { className: 'mic primary', type: 'button' }, '🎤 말하기');
  const hintBtn = h('button', { type: 'button' }, '힌트');

  const aiBubble = (text: string) =>
    h('div', { className: 'bubble ai' }, text,
      h('div', { className: 'tools' }, h('button', { type: 'button', onclick: () => void say(text) }, '다시 듣기')));

  const sleep = deps.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
  const scrollToEnd = () => window.scrollTo({ top: document.documentElement.scrollHeight, behavior: 'smooth' });
  const setStatus = (msg: string | Node) => {
    status.replaceChildren(msg);
    // the bottom bar grows with the message: keep the newest chat message visible above it
    if (msg !== '') scrollToEnd();
  };

  const renderGoals = () => {
    if (!mission) return;
    goalsCard.replaceChildren(
      h('div', { className: 'goals-head' },
        h('span', { className: 'goals-title' }, `🎯 ${mission.titleKo}`),
        h('span', { className: 'badge' }, `${mission.difficulty}단계`)),
      h('ul', {}, ...mission.goals.map((g, i) => {
        const done = achieved.includes(i + 1);
        return h('li', { 'data-done': String(done) }, g);
      })),
    );
  };

  const renderTopic = () => {
    topicEn.textContent = topic;
    topicCount.textContent = `이번 주제 문장 수: ${coach?.sentences ?? 0}`;
  };

  const refresh = () => {
    micBtn.textContent = listenCtrl ? '■ 다 말했어요' : '🎤 말하기';
    micBtn.disabled = listenCtrl ? false : busy || blocked;
    hintBtn.disabled = !coach || blocked || busy;
  };

  const showInHintBox = (label: string, text: string) => {
    hintBox.replaceChildren(h('div', { className: 'hint-label' }, label), h('div', { className: 'hint-text' }, text));
    hintBox.hidden = false;
  };
  const showNextHint = () => {
    if (!coach) return;
    const hint = nextHint(coach);
    coach = hint.state;
    if (!hint.text) {
      // the reply had no hint text for this step: show and repeat the question instead
      showInHintBox('질문', last.aiLine);
      void say(last.aiLine);
      return;
    }
    turnHintLevel = Math.max(turnHintLevel, HINT_LEVEL[hint.kind]);
    showInHintBox(HINT_LABEL[hint.kind], hint.text);
  };
  const showMeaning = () => showInHintBox('뜻', last.aiLineKo || '(아직 없어요)');
  hintBtn.addEventListener('click', showNextHint);

  /** Closes the mic, ends the saved session and evaluates a role-play mission (once). */
  const close = async (isAchieved: boolean): Promise<LevelChange> => {
    listenCtrl?.abort();
    mic?.close();
    mic = null;
    if (closed) return null;
    closed = true;
    // all goals done counts as achieved even if the user left before the summary
    isAchieved = isAchieved || (!!mission && achieved.length >= mission.goals.length);
    if (started) {
      if (isAchieved) await deps.db.updateSession(sessionId, { achieved: true });
      await deps.db.endSession(sessionId, Date.now());
    }
    // free talk has no difficulty; a usage-limit stop is not the learner's failure (spec 5.5)
    if (!scenario || blocked) return null;
    return deps.finishMission(scenario.id, { achieved: isAchieved, userTurns, corrections });
  };
  window.addEventListener('hashchange', () => void close(false), { once: true });

  // Free talk: a re-render picks a new topic (avoiding usedFreeTopics).
  const restart = () => void renderHomeMode(root, deps, opts);

  const handleCommand = async (r: TurnResult): Promise<boolean> => {
    switch (r.command) {
      case 'repeat':
        await say(last.aiLine);
        return true;
      case 'slower':
        rate = CONFIG.ttsRate.slow;
        await say(last.aiLine);
        return true;
      case 'korean':
        showMeaning();
        return true;
      case 'hint':
        showNextHint();
        return true;
      case 'goal':
        setStatus(isFree ? '프리토킹에는 목표가 없어요. 편하게 이야기해요.' : '목표는 위쪽 카드에서 확인하세요.');
        return true;
      case 'next':
        await close(false);
        restart();
        return true;
      case 'otherScenario':
        await close(false);
        if (scenario) navigate({ name: 'homeMode', kind: 'roleplay', scenarioId: nextScenario(scenario).id });
        else restart();
        return true;
      case 'stop':
        await finish(false);
        return true;
      default:
        return false;
    }
  };

  /** Retries busy/slow/offline errors twice before giving up (car mode has its own retry loop). */
  const sendWithRetry = async (req: TurnRequest, key: string): Promise<TurnResult> => {
    const delays = [2000, 4000];
    for (let attempt = 0; ; attempt++) {
      try {
        return await deps.send(req, key);
      } catch (e) {
        if (!(e instanceof NetworkError) || attempt >= delays.length || closed) throw e;
        setStatus('연결이 불안정해서 다시 시도하고 있어요…');
        await sleep(delays[attempt]);
      }
    }
  };

  const onMic = async () => {
    if (listenCtrl) {
      finishCtrl?.abort(); // second tap while listening = done talking, send now
      return;
    }
    if (busy || blocked || !coach) return;
    const ms = mission;
    deps.unlock();
    deps.stopSpeaking?.();
    busy = true;
    listenCtrl = new AbortController();
    const finishing = (finishCtrl = new AbortController());
    refresh();
    setStatus('듣는 중… 다 말하면 아래 버튼을 눌러 주세요.');
    try {
      mic ??= await deps.mic();
      const audio = await mic.listen({
        signal: listenCtrl.signal,
        finish: finishing.signal,
        silenceMs: CONFIG.homeSilenceMs,
      });
      listenCtrl = null;
      refresh();
      if (audio === 'idle') {
        setStatus('');
        return;
      }
      setStatus('생각 중…');
      const r = await sendWithRetry(
        {
          kind: opts.kind, scenario, mode: 'home', profile: profileText, history: history.slice(),
          weakPhrases: (await deps.db.topWeakPhrases(5)).map((w) => ({ original: w.original, better: w.better })),
          audioWav: encodeWav(audio, CONFIG.sampleRate), typedText: textArea.value.trim() || undefined,
          topic, ...(opts.kind === 'free' ? { topicSentences: coach.sentences } : {}),
          ...(ms ? { mission: ms, achieved: achieved.slice(), exchanges: userTurns } : {}),
        },
        apiKey,
      );
      if (closed) return; // the conversation ended (or the page was left) while waiting for the reply
      if (await handleCommand(r)) {
        if (!closed && r.command !== 'goal') setStatus('');
        return;
      }
      if (!r.transcript.trim()) {
        coach = countFail(coach);
        setStatus('잘 못 들었어요. 다시 말해 주세요.');
        return;
      }
      coach = afterTurn(coach, r);
      if (r.topic.trim()) topic = r.topic.trim();
      const turn: TurnRec = {
        id: newId(), sessionId, idx: idx++, at: Date.now(), transcript: r.transcript, aiLine: r.aiLine,
        correction: r.correction, pronunciation: r.pronunciation,
        sentenceCount: r.sentenceCount, stuck: r.stuck, hintLevel: turnHintLevel,
      };
      turnHintLevel = 0;
      turns.push(turn);
      userTurns++;
      if (r.correction) corrections++;
      if (!started) {
        started = true;
        await deps.db.startSession(
          ms
            ? {
              id: sessionId, scenarioId: scenario!.id, mode: 'home', startedAt, kind: 'roleplay',
              missionTitle: ms.titleKo, goals: ms.goals, difficulty: ms.difficulty,
            }
            : { id: sessionId, scenarioId: 'free', mode: 'home', startedAt, kind: 'free', missionTitle: free!.topicKo },
        );
      }
      await deps.db.addTurn(turn);
      history.push({ role: 'user', text: r.transcript }, { role: 'ai', text: r.aiLine });
      last = { aiLine: r.aiLine, aiLineKo: r.aiLineKo };
      let complete = false;
      let goalStatus = '';
      if (ms) {
        const fresh = r.goalsDone.filter((n) => n <= ms.goals.length && !achieved.includes(n));
        achieved.push(...fresh);
        renderGoals();
        const allGoals = achieved.length >= ms.goals.length;
        complete = allGoals && userTurns >= minExchanges(ms.difficulty);
        goalStatus = fresh.length && !complete ? (allGoals ? KO.goalsDoneKeepTalking : KO.goalOne) : '';
      } else {
        renderTopic();
      }
      chat.append(
        h('div', { className: 'bubble me' }, r.transcript,
          r.correction?.major ? h('span', { className: 'mark', title: '끝나고 확인해요' }, '•') : null),
        aiBubble(r.aiLine),
      );
      textArea.value = '';
      // Answered: close the hints (their steps stay for this question). Stuck on a new question: the old hint is stale.
      if (!r.stuck || r.newQuestion) hintBox.hidden = true;
      setStatus(goalStatus);
      // The bottom bar is sticky at the end of the page, so the page bottom = newest message just above it.
      scrollToEnd();
      await say(r.aiLine);
      if (closed) return; // user left while the reply was spoken
      if (complete) await finish(true);
    } catch (e) {
      if (e instanceof DOMException && e.name === 'AbortError') {
        // "다 말했어요" with nothing recorded counts as a failed try (spec 15.2)
        if (finishing.signal.aborted && !closed && coach) coach = countFail(coach);
        setStatus('');
      } else if (e instanceof RateLimitError) {
        setStatus(h('span', { className: 'error' }, '요청이 많아요. 잠시 후에 다시 눌러 주세요.'));
      } else if (e instanceof FatalApiError) {
        setStatus(
          h('span', { className: 'error' }, '앱 설정에 문제가 있어요. AI 모델 설정을 확인해 주세요.',
            h('small', { className: 'detail' }, ` (${e.message})`)),
        );
      } else if (e instanceof AuthError) {
        setStatus(h('span', { className: 'error' }, 'API 키에 문제가 있어요. ', h('a', { href: routeToHash({ name: 'settings' }) }, '설정에서 확인하기')));
      } else if (e instanceof QuotaError) {
        blocked = true;
        setStatus(h('span', { className: 'error' }, '오늘 무료 사용량이 끝났어요. 내일 다시 해 주세요.'));
      } else if (e instanceof NetworkError) {
        const msg =
          e.reason === 'busy'
            ? 'AI 서버가 바빠요. 잠시 후 다시 눌러 주세요.'
            : e.reason === 'timeout'
              ? 'AI 응답이 늦어요. 다시 눌러 주세요.'
              : '인터넷 연결을 확인하고 다시 눌러 주세요.';
        setStatus(h('span', { className: 'error' }, msg));
      } else if (e instanceof BadResponseError) {
        setStatus('잘 못 들었어요. 다시 말해 주세요.');
      } else {
        setStatus(h('span', { className: 'error' }, `문제가 생겼어요: ${(e as Error).message ?? e}`));
      }
    } finally {
      listenCtrl = null;
      finishCtrl = null;
      busy = false;
      refresh();
    }
  };
  micBtn.addEventListener('click', () => void onMic());

  const listenBtn = (text: string) => h('button', { type: 'button', onclick: () => void say(text) }, '듣기');

  const finish = async (isAchieved: boolean) => {
    const from = mission?.difficulty ?? 1;
    const change = await close(isAchieved);
    const changeText = levelChangeText(change, from);
    const key = keyCorrections(turns);
    const rest = turns.filter((t) => (t.correction && !key.includes(t)) || t.pronunciation);
    mount(
      root,
      h('header', {}, h('a', { href: '#/', className: 'back' }, '← 홈'), h('h1', {}, isAchieved ? `🎉 ${KO.goalAll}` : '오늘의 피드백')),
      mission ? h('p', { className: 'hint' }, `${mission.titleKo} · ${mission.difficulty}단계`) : null,
      free ? h('p', { className: 'hint' }, `💬 ${free.topicKo}`) : null,
      changeText ? h('p', { className: 'status' }, changeText) : null,
      h(
        'section',
        { className: 'summary' },
        h('div', { className: 'key-fixes' },
          h('h2', {}, '꼭 고칠 것'),
          key.length ? null : h('p', {}, '의미 전달에 문제 없었어요. 잘했어요!'),
          ...key.map((t) =>
            h('div', { className: 'item' },
              h('div', {}, `내가 한 말: ${t.transcript}`),
              h('div', { className: 'better' }, `더 자연스럽게: ${t.correction!.better}`),
              t.correction!.why ? h('div', { className: 'hint' }, t.correction!.why) : null,
              listenBtn(t.correction!.better)),
          )),
        rest.length
          ? h('details', { className: 'more' },
            h('summary', {}, '나머지 기록 더 보기'),
            ...rest.map((t) => {
              const fix = key.includes(t) ? null : t.correction;
              return h('div', { className: 'item' },
                h('div', {}, `내가 한 말: ${t.transcript}`),
                fix ? h('div', { className: 'better' }, `더 자연스럽게: ${fix.better}`) : null,
                fix?.why ? h('div', { className: 'hint' }, fix.why) : null,
                t.pronunciation ? h('div', { className: 'hint' }, `발음: ${t.pronunciation}`) : null,
                fix ? listenBtn(fix.better) : null);
            }))
          : null,
      ),
      h('button', { type: 'button', className: 'primary', onclick: restart }, isFree ? '다른 주제' : '다음 목표'),
      h('p', {}, h('a', { href: '#/review' }, '전체 기록 보기')),
    );
  };

  mount(
    root,
    h('header', {}, h('a', { href: '#/', className: 'back' }, '← 홈'), h('h1', {}, scenario?.titleKo ?? '프리토킹')),
    topicCard ?? goalsCard,
    chat,
    h('div', { className: 'dock' }, status, hintBox, writeFirst, hintBtn, micBtn,
      h('button', { type: 'button', onclick: () => void finish(false) }, '대화 끝내기')),
  );
  refresh();

  const begin = (openingLine: string, hints: Mission['openingHints']) => {
    history.push({ role: 'ai', text: openingLine });
    last = { aiLine: openingLine, aiLineKo: '' };
    coach = startQuestion(hints);
    chat.append(aiBubble(openingLine));
    busy = false;
    refresh();
  };

  if (free) {
    begin(free.openingLine, free.hints);
    renderTopic();
    return;
  }
  const m = await deps.startMission(scenario!);
  if (closed) return;
  mission = m;
  renderGoals();
  begin(m.openingLine, m.openingHints);
}
