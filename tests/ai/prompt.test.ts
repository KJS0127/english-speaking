import { buildSystemPrompt, buildBody, type TurnRequest } from '../../src/ai/prompt';
import { RESPONSE_SCHEMA } from '../../src/ai/schema';
import { SCENARIOS } from '../../src/scenarios';

const PROFILE = 'Speaking level: beginner\nInterests: travel, family';

const base: TurnRequest = {
  kind: 'roleplay', scenario: SCENARIOS[0], mode: 'home', profile: PROFILE,
  history: [{ role: 'ai', text: 'Hi there' }, { role: 'user', text: 'Hello' }],
  weakPhrases: [{ original: 'I want coffee', better: "I'd like a coffee" }],
  audioWav: new Uint8Array([1, 2, 3]),
};

const free: TurnRequest = { ...base, kind: 'free', scenario: null, topic: 'weekend trip' };

const mission = {
  titleKo: '라테 주문', goals: ['큰 사이즈 라테 주문하기', '영수증 요청하기'], situationEn: 'The card reader is broken.',
  openingLine: 'Hi!', openingHints: { keyword: 'k', phrase: 'p', starter: 's', example: 'e' },  difficulty: 4, source: 'ai' as const,
};

test('system prompt includes scenario setup for role-play and no practice level', () => {
  const p = buildSystemPrompt(base);
  expect(p).toContain(`Role-play: ${SCENARIOS[0].setupEn}`);
  expect(p).not.toMatch(/Practice level/i);
});

test('includes coach rules: one question, follow-ups to 3-5 sentences, no grammar correction in aiLine', () => {
  for (const req of [base, free]) {
    const p = buildSystemPrompt(req);
    expect(p).toMatch(/1:1 speaking coach/i);
    expect(p).toMatch(/not perfect grammar/i);
    expect(p).toContain('at most 2 short sentences and exactly ONE question');
    expect(p).toMatch(/do not change the subject/i);
    expect(p).toContain('3-5 sentences');
    for (const q of ['Why?', 'What happened next?', 'How did you feel?', 'Can you give me an example?']) expect(p).toContain(q);
    expect(p).toMatch(/never correct grammar inside aiLine/i);
    expect(p).toMatch(/adding reasons\/examples/i);
    expect(p).toMatch(/new expression.*use it right away/i);
  }
});

test('includes the student profile text', () => {
  expect(buildSystemPrompt(base)).toContain(`Student profile:\n${PROFILE}`);
  expect(buildSystemPrompt(free)).toContain(`Student profile:\n${PROFILE}`);
});

test('free talk mentions the current topic and has no role-play or goals', () => {
  const p = buildSystemPrompt(free);
  expect(p).toContain("Free talk. Ask about the learner's interests from the profile.");
  expect(p).toContain('Current topic: weekend trip.');
  expect(p).toContain('Once the learner has said 5 or more sentences on this topic, move to a new topic from the learner\'s interests and set newTopic=true.');
  expect(p).toContain('next = "다음", "다음 목표", "next" (next topic or mission (in role-play: give up this mission and start a new one))');
  expect(p.replace("in role-play: give up", "")).not.toMatch(/role-play/i);
  expect(p).not.toContain('goalsDone');
  expect(p).not.toContain('Difficulty');
  expect(p).not.toContain('Stay in role');
});

test('free talk ignores a mission even if one is passed', () => {
  const p = buildSystemPrompt({ ...free, mission, achieved: [] });
  expect(p).not.toContain('goalsDone');
  expect(p).not.toContain(mission.situationEn);
});

test('role-play keeps goals and minimum exchanges and adds the follow-up rule', () => {
  const p = buildSystemPrompt({ ...base, mission, achieved: [], exchanges: 0 });
  expect(p).toContain('2. [todo] 영수증 요청하기');
  expect(p).toContain('the conversation must last at least 6 exchanges');
  expect(p).toContain('Stay in role, but still use follow-up questions so the learner speaks in longer answers.');
  expect(p).not.toContain('Free talk');
});

test('describes hints, stuck, newQuestion, newTopic and major corrections', () => {
  const p = buildSystemPrompt(base);
  expect(p).toMatch(/- hints:.*keyword.*phrase.*starter.*example/);
  expect(p).toMatch(/example = one short, easy sentence/i);
  expect(p).toMatch(/- sentenceCount:/);
  expect(p).toMatch(/- stuck:.*silen.*I don't know.*only Korean.*unrelated/i);
  expect(p).toMatch(/- newQuestion:/);
  expect(p).toMatch(/- newTopic:/);
  expect(p).toMatch(/- topic:/);
  expect(p).toContain('major: true only if the error blocks the meaning');
  expect(p).not.toContain('suggestedReply');
  expect(buildSystemPrompt({ ...base, mission, achieved: [] })).not.toContain('suggestedReply');
});

test('car mode prompt asks for extra short AI lines', () => {
  expect(buildSystemPrompt({ ...base, mode: 'car' })).toMatch(/learner is driving/i);
  expect(buildSystemPrompt(base)).not.toMatch(/learner is driving/i);
});

test('weak phrases are listed for reuse', () => {
  expect(buildSystemPrompt(base)).toContain("I'd like a coffee");
  expect(buildSystemPrompt(free)).toContain("I'd like a coffee");
});

test('command detection covers Korean and English words', () => {
  const p = buildSystemPrompt({ ...base, mode: 'car' });
  for (const w of ['다시', 'repeat', '천천히', '한국어로', '힌트', '다음', '그만']) expect(p).toContain(w);
});

test('buildBody sends audio inline as wav and json schema', () => {
  const body = buildBody(base) as any;
  const last = body.contents[body.contents.length - 1];
  expect(last.role).toBe('user');
  expect(last.parts[last.parts.length - 1]).toEqual({ inlineData: { mimeType: 'audio/wav', data: 'AQID' } });
  expect(body.generationConfig.responseMimeType).toBe('application/json');
  expect(body.generationConfig.responseJsonSchema).toBe(RESPONSE_SCHEMA);
  expect(body.systemInstruction.parts[0].text).toBe(buildSystemPrompt(base));
});

test('history items appear as text parts with roles user/model', () => {
  const body = buildBody(base) as any;
  expect(body.contents[0]).toEqual({ role: 'model', parts: [{ text: 'Hi there' }] });
  expect(body.contents[1]).toEqual({ role: 'user', parts: [{ text: 'Hello' }] });
});

test('typedText is sent as the intended sentence', () => {
  const body = buildBody({ ...base, typedText: 'I want a latte' }) as any;
  const last = body.contents[body.contents.length - 1];
  expect(last.parts[0].text).toContain('Intended sentence: I want a latte');
});

test('base64 handles large audio without stack overflow', () => {
  const big = new Uint8Array(500_000).fill(65);
  const body = buildBody({ ...base, audioWav: big }) as any;
  const data: string = body.contents[body.contents.length - 1].parts.at(-1).inlineData.data;
  expect(data.length).toBe(Math.ceil(500_000 / 3) * 4);
});

test('system prompt lists numbered goals and marks achieved ones', () => {
  const p = buildSystemPrompt({ ...base, mission, achieved: [1] });
  expect(p).toContain('The card reader is broken.');
  expect(p).toContain('1. [done] 큰 사이즈 라테 주문하기');
  expect(p).toContain('2. [todo] 영수증 요청하기');
  expect(p).toContain('goalsDone');
  expect(p).toMatch(/never say the learner's line/i);
});

test('system prompt includes the difficulty description', () => {
  const p = buildSystemPrompt({ ...base, mission, achieved: [] });
  expect(p).toContain('Difficulty 4 of 5');
});

test('command detection covers goal and other-scenario commands', () => {
  const p = buildSystemPrompt({ ...base, mission, achieved: [] });
  for (const w of ['목표', 'goal', '다른 상황', 'otherScenario']) expect(p).toContain(w);
});

test('role-play pacing: exchange count, minimum, follow-up questions, one goal per turn', () => {
  const p = buildSystemPrompt({ ...base, mission, achieved: [], exchanges: 1 });
  expect(p).toContain('This is exchange 2; the conversation must last at least 6 exchanges');
  expect(p).toMatch(/follow-up question/i);
  expect(p).toMatch(/at most one goal per turn/i);
  expect(p).toMatch(/do not wrap up/i);
  expect(p).not.toMatch(/wrap up politely now/i);
});

test('wrap-up is allowed only once the minimum is reached', () => {
  const p = buildSystemPrompt({ ...base, mission, achieved: [1], exchanges: 5 });
  expect(p).toContain('This is exchange 6');
  expect(p).toMatch(/wrap up politely now/i);
});

test('a goal is not done while the AI is still asking about it', () => {
  const p = buildSystemPrompt({ ...base, mission, achieved: [], exchanges: 0 });
  expect(p).toMatch(/if your aiLine still asks about a goal, that goal is NOT done/i);
  expect(p).toMatch(/every part of the goal/i);
});

test('role-play hints answer the aiLine question, not a remaining goal', () => {
  const p = buildSystemPrompt({ ...base, mission, achieved: [] });
  expect(p).not.toContain('hints should help with a remaining goal');
  expect(p).toContain('Steer gently toward the remaining goals with your aiLine question; hints must answer that question.');
});

test('wrap-up is the explicit no-question exception and comes after the follow-up rule', () => {
  const p = buildSystemPrompt({ ...base, mission, achieved: [1], exchanges: 5 });
  expect(p).toContain('wrap up politely now in aiLine; this is the only role-play case where aiLine has no question.');
  expect(p.indexOf('Stay in role')).toBeGreaterThan(-1);
  expect(p.indexOf('Stay in role')).toBeLessThan(p.indexOf('wrap up politely now'));
  expect(p.trimEnd().endsWith('Stay in role, but still use follow-up questions so the learner speaks in longer answers.')).toBe(false);
});

test('command turns need no question and reset coach flags', () => {
  const p = buildSystemPrompt(base);
  expect(p).toContain('short acknowledgement (it needs no question), and set stuck=false, newQuestion=false, newTopic=false, sentenceCount=0.');
  expect(p).toMatch(/exactly ONE question \(the only exceptions are a command acknowledgement and a final wrap-up\)/);
});

test('newTopic implies newQuestion, and re-asking after a stuck answer is not a new question', () => {
  const p = buildSystemPrompt(free);
  expect(p).toContain('newTopic=true always means newQuestion=true.');
  expect(p).toContain('If the learner was stuck and you repeat or rephrase the same question, newQuestion is false.');
});

test('rule 3 asks for a follow-up while the topic has fewer than 3 sentences', () => {
  expect(buildSystemPrompt(free)).toContain('If the learner has said fewer than 3 sentences on this topic, do not change the subject: ask ONE follow-up');
});

test('topic sentence count line appears only when topicSentences is given', () => {
  expect(buildSystemPrompt({ ...free, topicSentences: 2 })).toContain('The learner has said 2 sentences on this topic so far.');
  expect(buildSystemPrompt({ ...base, topicSentences: 0 })).toContain('The learner has said 0 sentences on this topic so far.');
  expect(buildSystemPrompt(free)).not.toContain('sentences on this topic so far');
});

test('free talk in car mode with an empty profile still builds a coach prompt', () => {
  const p = buildSystemPrompt({ ...free, mode: 'car', profile: '', weakPhrases: [] });
  expect(p).toContain('Student profile:');
  expect(p).toContain('Free talk.');
  expect(p).toMatch(/learner is driving/i);
  expect(p).not.toMatch(/^Role-play:/im);
  expect(p).not.toContain('Stay in role');
  expect(p).not.toContain('undefined');
});
