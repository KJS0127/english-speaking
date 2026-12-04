import type { Scenario } from '../scenarios';
import { DIFFICULTY_DESC, minExchanges, type Mission } from '../missions';
import { RESPONSE_SCHEMA, type ConversationKind } from './schema';

export interface HistoryItem {
  role: 'user' | 'ai';
  text: string;
}

export interface TurnRequest {
  kind: ConversationKind;
  scenario: Scenario | null; // null in free talk
  mode: 'home' | 'car';
  profile: string; // profileForPrompt() text
  history: HistoryItem[];
  weakPhrases: { original: string; better: string }[];
  audioWav: Uint8Array;
  typedText?: string;
  topic?: string; // current free-talk topic
  topicSentences?: number; // learner sentences on the current topic so far
  mission?: Mission;
  achieved?: number[]; // 1-based goal numbers already achieved
  exchanges?: number; // learner turns already completed in this mission
}

const COACH_RULES = [
  'You are a 1:1 speaking coach for English. The learner is a Korean adult beginner who writes English fairly well but rarely speaks it.',
  'Coach rules:',
  '1. Your goal is to help the learner start speaking fast and keep going, not perfect grammar.',
  '2. aiLine: at most 2 short sentences and exactly ONE question (the only exceptions are a command acknowledgement and a final wrap-up).',
  '3. If the learner has said fewer than 3 sentences on this topic, do not change the subject: ask ONE follow-up (Why? / What happened next? / How did you feel? / Can you give me an example?) until they have said 3-5 sentences on this topic.',
  '4. Never correct grammar inside aiLine. If the meaning is clear, just keep the conversation going.',
  '5. Training priorities: starting to speak, one-sentence answers, adding reasons/examples, repeating the same easy words.',
  '6. When you teach a new expression, ask them to use it right away.',
];

const FIELD_RULES = [
  'Each turn you receive the learner\'s voice recording. Do all of this in ONE JSON response:',
  '- transcript: write exactly what the learner said. If nothing intelligible was said, use "".',
  '- aiLine: your next line in simple, clear English, following the coach rules.',
  '- aiLineKo: the Korean meaning of aiLine.',
  '- hints: four staged hints for answering the question in YOUR aiLine, from weakest to strongest: keyword = 1-3 key words, phrase = a short useful phrase, starter = the beginning of a sentence the learner can finish, example = one short, easy sentence that answers the question.',
  '- sentenceCount: the number of English sentences the learner said this turn (0 if none or only a command).',
  '- stuck: true if the learner could not answer: silence or near-silent audio, "I don\'t know" or giving up, only Korean, or something unrelated to the question. Otherwise false.',
  '- newQuestion: true if aiLine starts a new question; false for a follow-up question on the same answer. If the learner was stuck and you repeat or rephrase the same question, newQuestion is false.',
  '- newTopic: true if aiLine moves the conversation to a different topic. newTopic=true always means newQuestion=true.',
  '- topic: a short English label of the current topic.',
  '- correction: only if the learner\'s sentence was wrong or unnatural, give {original, better, why, major}. "why" is a short Korean explanation. major: true only if the error blocks the meaning. Otherwise null. Never put corrections inside aiLine.',
  '- pronunciation: only if a word was clearly mispronounced, a short Korean tip (e.g. which sound). Otherwise null.',
  '- command: detect if the learner gave a control command instead of answering:',
  '  repeat = "다시", "다시 말해줘", "repeat", "say that again"',
  '  slower = "천천히", "slower", "slowly please"',
  '  korean = "한국어로", "in Korean", "무슨 뜻이야"',
  '  hint = "힌트", "hint", "help me"',
  '  next = "다음", "다음 목표", "next" (next topic or mission (in role-play: give up this mission and start a new one))',
  '  otherScenario = "다른 상황", "different situation"',
  '  goal = "목표", "goal", "what\'s my goal"',
  '  stop = "그만", "끝", "stop"',
  '  Otherwise "none". When command is not "none", still fill aiLine with a short acknowledgement (it needs no question), and set stuck=false, newQuestion=false, newTopic=false, sentenceCount=0.',
];

function missionLines(req: TurnRequest, mission: Mission): string[] {
  const done = new Set(req.achieved ?? []);
  const lines = [
    `Difficulty ${mission.difficulty} of 5: ${DIFFICULTY_DESC[mission.difficulty] ?? ''}`,
    `This conversation's situation: ${mission.situationEn}`,
    'The learner has these goals (numbered):',
    ...mission.goals.map((g, i) => `${i + 1}. [${done.has(i + 1) ? 'done' : 'todo'}] ${g}`),
    '- goalsDone: list the numbers of [todo] goals the learner clearly achieved in THIS turn (else []).',
    '- Play the role like a real person: greet, react, and ask a follow-up question or confirm details every turn. Reveal hidden details only when asked.',
    '- Handle at most one goal per turn. If the learner says everything at once, still ask natural follow-up questions.',
    '- Mark a goal done only when every part of the goal is resolved in the conversation, not when it is merely mentioned. If your aiLine still asks about a goal, that goal is NOT done yet (for example, you still ask about an option, a detail or a confirmation).',
    '- Steer gently toward the remaining goals with your aiLine question; hints must answer that question. If the learner drifts, bring them back. Never say the learner\'s line for them.',
  ];
  const n = (req.exchanges ?? 0) + 1;
  const min = minExchanges(mission.difficulty);
  lines.push(`- This is exchange ${n}; the conversation must last at least ${min} exchanges.`);
  if (n >= min) {
    lines.push('- If all goals are done after this turn, wrap up politely now in aiLine; this is the only role-play case where aiLine has no question.');
  } else {
    lines.push(
      '- Do not wrap up or say goodbye yet. If all goals are already done, keep the role-play going with natural related talk (small talk, an extra question, a recommendation).',
    );
  }
  return lines;
}

function kindLines(req: TurnRequest): string[] {
  const lines: string[] = [];
  if (req.kind === 'free') {
    lines.push(
      `Free talk. Ask about the learner's interests from the profile. Current topic: ${req.topic?.trim() || 'not chosen yet'}. Once the learner has said 5 or more sentences on this topic, move to a new topic from the learner's interests and set newTopic=true.`,
    );
  } else {
    if (req.scenario) lines.push(`Role-play: ${req.scenario.setupEn}`);
    lines.push('Stay in role, but still use follow-up questions so the learner speaks in longer answers.');
    if (req.mission) lines.push(...missionLines(req, req.mission));
  }
  if (req.topicSentences !== undefined) {
    lines.push(`The learner has said ${req.topicSentences} sentences on this topic so far.`);
  }
  return lines;
}

export function buildSystemPrompt(req: TurnRequest): string {
  const lines = [...COACH_RULES, '', 'Student profile:', req.profile, '', ...FIELD_RULES, '', ...kindLines(req)];
  if (req.mode === 'car') {
    lines.push('', 'The learner is driving. Keep aiLine even shorter: one short sentence is best. Be calm and never rush the learner.');
  }
  if (req.weakPhrases.length) {
    lines.push('', 'The learner often gets these wrong. Naturally create chances to use the better forms:');
    for (const p of req.weakPhrases) lines.push(`- "${p.original}" → "${p.better}"`);
  }
  return lines.join('\n');
}

export function toBase64(bytes: Uint8Array): string {
  let bin = '';
  const CHUNK = 0x8000;
  for (let i = 0; i < bytes.length; i += CHUNK) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + CHUNK)));
  }
  return btoa(bin);
}

export function buildBody(req: TurnRequest): object {
  const contents = req.history.map((h) => ({
    role: h.role === 'ai' ? 'model' : 'user',
    parts: [{ text: h.text }],
  }));
  const parts: object[] = [];
  if (req.typedText?.trim()) parts.push({ text: `Intended sentence: ${req.typedText.trim()}` });
  parts.push({ inlineData: { mimeType: 'audio/wav', data: toBase64(req.audioWav) } });
  contents.push({ role: 'user', parts } as (typeof contents)[number]);
  return {
    systemInstruction: { parts: [{ text: buildSystemPrompt(req) }] },
    contents,
    generationConfig: { responseMimeType: 'application/json', responseJsonSchema: RESPONSE_SCHEMA },
  };
}
