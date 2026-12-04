# 코치 개편 1차 Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** 앱 전체를 1:1 말하기 코치 방식으로 바꾸는 1차 작업: 모드 선택 첫 화면(프리토킹/롤플레이), 학생 프로필, 코치 규칙 프롬프트, 단계별 힌트, 교정 최대 2개.

**Architecture:** AI 응답 형식에 4단계 힌트·문장 수·막힘·새 질문/새 주제 표시를 추가하고, 힌트 단계와 주제별 문장 수는 순수 함수 모듈(`src/session/coach.ts`)이 관리한다. 대화 종류(`kind: 'free' | 'roleplay'`)를 집 모드·차 모드·경로·세션 기록에 넣고, 프리토킹은 목표·난이도 없이 코드에 써 둔 주제 질문으로 시작한다. 턴당 요청 1번 원칙은 그대로 둔다.

**Tech Stack:** Vite 5, TypeScript(strict), Vitest + jsdom + fake-indexeddb, idb, Gemini REST(`responseJsonSchema`), iOS speechSynthesis.

**Spec:** `docs/superpowers/specs/2026-12-04-coach-overhaul-design.md` (1차 = 3장 표의 1차 행, 5.1~5.4, 6, 7(1차 필드), 8, 9, 15장 1~3)

## Global Constraints

- 사용자에게 보이거나 들리는 모든 문구는 **한국어** (AI의 영어 대사·힌트 영어 문장 제외).
- 턴당 Gemini 요청 1번. 1차에서 새 요청 종류를 추가하지 않는다 (목표 생성 요청에 필드만 추가).
- AI 대사(aiLine)는 최대 2문장, 질문은 하나.
- 실전 모드, 말 늘리기, 다시 말하기, 리포트, 프로필 압축, 표현 추적은 **이번 계획에 없다** (2·3차).
- 기존 기능 유지: 롤플레이 목표 미션, 최소 대화 수, 난이도 자동 조절, 약점 표현, 재시도·오류 안내, 차 모드 그만/일시정지, "다 말했어요".
- 기존 주소 `#/home/<scenarioId>`, `#/car/<scenarioId>`는 롤플레이로 열린다.
- 모든 변경은 테스트 먼저(TDD). 브랜치 `feat/coach`에서 작업.
- 배포 시 `public/sw.js`의 캐시 이름을 `speaking-v8`로 올린다.

## Review Focus

1. **AI가 새 필드를 빠뜨리거나 이상한 값을 보낼 때** (hints 없음, sentenceCount 음수/문자열, newQuestion 누락) → 기본값으로 동작하고 대화가 멈추지 않아야 한다. → Task 2 테스트.
2. **첫 질문(오프닝)에서 바로 힌트를 누를 때** → 오프닝 힌트가 보여야 한다 (목표 생성 실패로 예비 목표를 쓴 경우 포함). → Task 4, 7 테스트.
3. **힌트를 계속 눌렀지만 한 번도 말하지 않았을 때** → 예시 문장이 나오지 않고 "한 번 더 말해 보세요"가 나와야 한다. 빈 녹음 전송·차 모드 무응답은 실패로 세어야 한다. → Task 3, 7, 8 테스트.
4. **프리토킹에서 목표 관련 명령(목표, 다음, 다른 상황)을 말할 때** → 멈추거나 롤플레이 동작(난이도 평가)을 하지 않고 안내·새 주제로 처리. → Task 8 테스트.
5. **프로필이 비었거나 아주 길 때** → 기본 프로필로 대체되고, 프롬프트에는 항목당 200자까지만 들어간다. → Task 1 테스트.

---

## File Structure

| 파일 | 책임 |
|---|---|
| `src/profile.ts` (새) | 학생 프로필 타입, 기본값, 불러오기/저장, 프롬프트용 문자열 |
| `src/ui/profile.ts` (새) | 프로필 편집 화면 |
| `src/session/coach.ts` (새) | 힌트 단계 상태, 주제별 문장 수, 교정 최대 2개 선택 |
| `src/freeTalk.ts` (새) | 프리토킹 주제 은행과 주제 고르기 |
| `src/ai/schema.ts` | 응답 필드 추가, `suggestedReply` 제거 |
| `src/ai/prompt.ts` | 코치 규칙, kind, profile, topic |
| `src/ai/mission.ts`, `src/missions.ts`, `src/scenarios.ts` | 오프닝 힌트, 모든 난이도 돌발 상황 |
| `src/ui/router.ts`, `src/ui/home.ts`, `src/ui/pick.ts`(새), `src/main.ts` | 경로와 첫 화면, 상황 목록 화면 |
| `src/ui/homeMode.ts` | 집 모드 코치 화면 |
| `src/session/carLoop.ts`, `src/ui/carMode.ts`, `src/session/phrases.ts` | 차 모드 |
| `src/store/db.ts`, `src/ui/review.ts` | 세션 kind, 턴 필드, 복습 화면 제목 |

공통 타입 (Task 2에서 `src/ai/schema.ts`에 정의):
```ts
export interface Hints { keyword: string; phrase: string; starter: string; example: string }
export type ConversationKind = 'free' | 'roleplay';
```

---

### Task 1: 학생 프로필

**Files:**
- Create: `src/profile.ts`, `src/ui/profile.ts`
- Modify: `src/ui/router.ts` (route `{ name: 'profile' }`, hash `#/profile`), `src/main.ts`
- Test: `tests/profile.test.ts`, `tests/ui/profile.test.ts`

**Interfaces:**
- Produces:
  - `interface StudentProfile { level: string; needs: string; goals: string; stuck: string; interests: string }`
  - `const DEFAULT_PROFILE: StudentProfile`
  - `loadProfile(db: Pick<Db,'getSetting'>): Promise<StudentProfile>` — settings `profile`; 없거나 항목이 빈 문자열이면 그 항목은 기본값
  - `saveProfile(db: Pick<Db,'setSetting'>, p: StudentProfile): Promise<void>`
  - `profileForPrompt(p: StudentProfile): string` — 영어 라벨 5줄 (`Speaking level: …` / `Needs English for: …` / `Goals: …` / `Often gets stuck when: …` / `Interests: …`), 각 값은 공백 정리 후 200자로 자름
  - `renderProfile(root: HTMLElement, db: Db): Promise<void>`

기본값 (스펙 5.2 그대로):
- level: `초급. 영어 문서는 자주 쓰지만 말하기는 거의 안 해 봄`
- needs: `일상, 여행, 비즈니스`
- goals: `외국인과 10분 자연스럽게 대화하기 / 해외여행에서 예상 못 한 질문에 혼자 대답하기 / 회의·통화에서 내 의견 말하기`
- stuck: `갑자기 질문을 받으면 첫 문장이 안 나옴 / 한 문장으로 끝남`
- interests: `여행, 비즈니스, 일상생활, 가족`

- [ ] **Step 1: Write failing tests** — `tests/profile.test.ts`:
  - `loadProfile returns DEFAULT_PROFILE when nothing saved`
  - `loadProfile fills empty fields with defaults` (저장값 `{ ...DEFAULT_PROFILE, interests: '  ' }` → interests가 기본값)
  - `profileForPrompt has 5 labelled lines and cuts each value to 200 chars` (`goals: 'a'.repeat(500)` → 해당 줄 값 길이 200)
  - `tests/ui/profile.test.ts`: `shows the five fields with labels in Korean and saves edits` (라벨: 현재 말하기 수준 / 영어가 필요한 상황 / 구체적인 목표 / 자주 막히는 상황 / 관심 있는 대화 주제; textarea 수정 후 "저장" 클릭 → `getSetting('profile')`에 반영, "저장했어요" 표시)
- [ ] **Step 2: Run** `npx vitest run tests/profile.test.ts tests/ui/profile.test.ts` — FAIL (모듈 없음)
- [ ] **Step 3: Implement** 위 Interfaces. 화면은 settings 화면 스타일을 따르고, 헤더에 `← 홈`. router에 profile 경로 추가, main에서 렌더.
- [ ] **Step 4: Run** 같은 명령 + `npx vitest run tests/ui/shell.test.ts` — PASS
- [ ] **Step 5: Commit** `feat: student profile screen and defaults`

---

### Task 2: 응답 형식 (schema)

**Files:**
- Modify: `src/ai/schema.ts`
- Test: `tests/ai/schema.test.ts`

**Interfaces:**
- Produces (TurnResult 최종 형태):
```ts
export interface Correction { original: string; better: string; why: string; major: boolean }
export interface TurnResult {
  transcript: string; command: Command; aiLine: string; aiLineKo: string;
  hints: Hints; sentenceCount: number; stuck: boolean; newQuestion: boolean; newTopic: boolean; topic: string;
  correction: Correction | null; pronunciation: string | null; goalsDone: number[];
}
```
- `suggestedReply` 삭제. Command 목록은 그대로.
- RESPONSE_SCHEMA: `hints`(object, 4개 string 필수), `sentenceCount`(integer), `stuck`/`newQuestion`/`newTopic`(boolean), `topic`(string), `correction.major`(boolean, required) 추가. 모두 required 목록에 넣는다. description은 스펙 7장 표 의미대로 영어로.

- [ ] **Step 1: Write failing tests**:
  - `parses hints, sentenceCount, stuck, newQuestion, newTopic, topic`
  - `missing coach fields fall back to defaults` → hints 4개 모두 `''`, sentenceCount 0, stuck/newQuestion/newTopic false, topic `''`
  - `sentenceCount must be a non-negative integer` (`-2`, `'3'`, `2.5` → 0; `4` → 4)
  - `correction.major defaults to false and reads true`
  - `schema requires the new fields` (`RESPONSE_SCHEMA.required`에 `hints`,`sentenceCount`,`stuck`,`newQuestion`,`newTopic`,`topic` 포함, `suggestedReply` 미포함)
  - 기존 `suggestedReply` 관련 단언은 삭제
- [ ] **Step 2: Run** `npx vitest run tests/ai/schema.test.ts` — FAIL
- [ ] **Step 3: Implement** 파싱. hints가 객체가 아니면 빈 hints, 각 키는 문자열 아니면 `''`.
- [ ] **Step 4: Run** 같은 명령 — PASS. `npx tsc --noEmit`은 이 시점에 다른 파일 오류가 날 수 있으며 Task 5·7·8에서 해소된다 (이 Task에서 `suggestedReply`를 쓰는 곳은 컴파일만 되도록 `hints.example`로 바꿔 둔다: `homeMode.ts`, `carLoop.ts`).
- [ ] **Step 5: Commit** `feat: coach fields in AI response`

---

### Task 3: 코치 상태 모듈 (힌트 단계, 문장 수, 교정 2개)

**Files:**
- Create: `src/session/coach.ts`
- Test: `tests/session/coach.test.ts`

**Interfaces:**
- Consumes: `Hints`, `TurnResult`(Task 2), `TurnRec`(db)
- Produces:
```ts
export type HintKind = 'keyword' | 'phrase' | 'starter' | 'example' | 'tryAgain';
export interface CoachState { hints: Hints; step: number; fails: number; sentences: number }
export function startQuestion(hints: Hints): CoachState            // step 0, fails 0, sentences 0
export function nextHint(s: CoachState): { state: CoachState; kind: HintKind; text: string }
export function afterTurn(s: CoachState, r: Pick<TurnResult,'hints'|'stuck'|'newQuestion'|'newTopic'|'sentenceCount'>): CoachState
export function countFail(s: CoachState): CoachState               // fails + 1 (빈 녹음, 차 무응답)
export function keyCorrections(turns: TurnRec[]): TurnRec[]          // correction.major === true 인 것 앞에서부터 최대 2개
export const MAX_KEY_CORRECTIONS = 2;
```
규칙 (스펙 8, 15-2·3):
- `nextHint`: step 0→`keyword`, 1→`phrase`, 2→`starter`, 그 이후: `fails >= 2`면 `example`(text=hints.example), 아니면 `tryAgain`(text=hints.starter). step은 3에서 멈춘다(최대 3, example/tryAgain 반복 가능). 해당 단계 텍스트가 빈 문자열이면 다음 비지 않은 단계로 건너뛴다.
- `afterTurn`: hints는 항상 새 응답 것으로 교체. `stuck`이면 fails+1. `newQuestion`이면 step=0, fails=0. `newTopic`이면 sentences=0 후, stuck이 아니면 sentences += sentenceCount. (주제가 바뀌는 턴에 말한 문장은 이전 주제의 것이므로 newTopic이면 0으로만 둔다.)

- [ ] **Step 1: Write failing tests**:
  - `hints go keyword → phrase → starter`
  - `after starter, fewer than 2 fails gives tryAgain with the starter`
  - `after starter, 2 fails gives the example`
  - `empty hint steps are skipped` (keyword `''` → 첫 nextHint가 phrase)
  - `stuck turn counts a fail and keeps the step`
  - `newQuestion resets step and fails`
  - `sentences add up within a topic and reset to 0 on newTopic`
  - `countFail adds one fail`
  - `keyCorrections returns at most 2 major corrections in order and ignores minor ones` (major 3개+minor 2개 → 첫 두 major)
- [ ] **Step 2: Run** `npx vitest run tests/session/coach.test.ts` — FAIL
- [ ] **Step 3: Implement** `src/session/coach.ts`
- [ ] **Step 4: Run** — PASS
- [ ] **Step 5: Commit** `feat: hint ladder, topic sentence count and key corrections`

---

### Task 4: 오프닝 힌트 (프리토킹 주제 은행, 상황, 목표 생성)

**Files:**
- Create: `src/freeTalk.ts`
- Modify: `src/scenarios.ts`, `src/missions.ts`, `src/ai/mission.ts`
- Test: `tests/freeTalk.test.ts`, `tests/scenarios.test.ts`, `tests/ai/mission.test.ts`, `tests/session/missions.test.ts`

**Interfaces:**
- Produces:
  - `Scenario.openingHints: Hints` (자유 대화 `free-talk` 상황은 SCENARIOS에서 삭제하고 `Category`에서 `'free'` 제거; `CATEGORY_LABEL` 갱신)
  - `Mission.openingHints: Hints` — AI 목표는 응답의 `openingHints`, 예비 목표는 `scenario.openingHints`
  - `interface FreeOpening { area: 'travel'|'business'|'daily'|'family'; topicKo: string; topic: string; openingLine: string; hints: Hints }`
  - `FREE_OPENINGS: FreeOpening[]` — 영역마다 3개 이상 (총 12개 이상). openingLine은 질문 하나, 짧은 영어. hints는 그 질문에 답하는 4단계.
  - `pickFreeOpening(interests: string, recentTopics: string[], rand?: () => number): FreeOpening` — interests 문자열에서 영역 찾기: `여행|travel`→travel, `비즈니스|회사|업무|일|business|work`→business, `일상|daily`→daily, `가족|family`→family. 맞는 영역이 없으면 전체에서. recentTopics(topic 영어)에 있는 건 피하되 모두 최근이면 그냥 고른다.
- MISSION_SCHEMA에 `openingHints`(object, 4개 string) 추가·required. 4개 중 하나라도 비면 `BadResponseError` → 기존처럼 예비 목표로 대체.
- buildMissionBody 돌발 상황 문구: difficulty ≥3은 기존 문구 유지, 1~2는 `Include one small, easy surprise (e.g. a simple extra question or a minor change).` (스펙 6장 롤플레이).

- [ ] **Step 1: Write failing tests**:
  - scenarios: `every scenario has four non-empty opening hints`, `there is no free-talk scenario`
  - freeTalk: `each area has at least 3 openings with complete hints`, `picks only from areas named in interests` (`'가족'` → area family), `falls back to all areas when nothing matches`, `avoids recent topics when possible`
  - mission: `mission body asks for openingHints`, `easy missions get one small surprise`, `missing openingHints is a bad response`, `generateMission returns openingHints`
  - missions: `fallbackMission uses the scenario's opening hints`
- [ ] **Step 2: Run** `npx vitest run tests/freeTalk.test.ts tests/scenarios.test.ts tests/ai/mission.test.ts tests/session/missions.test.ts` — FAIL
- [ ] **Step 3: Implement**. 상황 12개 각각 openingLine에 맞는 힌트를 작성한다 (예: 카페 "Hi there! What can I get for you today?" → keyword `latte, size`, phrase `I'd like a…`, starter `Can I get a…`, example `Can I get a medium latte, please?`).
- [ ] **Step 4: Run** 같은 명령 — PASS
- [ ] **Step 5: Commit** `feat: opening hints for free talk, scenarios and missions`

---

### Task 5: 코치 프롬프트

**Files:**
- Modify: `src/ai/prompt.ts`
- Test: `tests/ai/prompt.test.ts`, `tests/ai/gemini.test.ts`(req 픽스처만)

**Interfaces:**
- Consumes: `profileForPrompt`(Task 1), `ConversationKind`(Task 2)
- Produces — TurnRequest 최종 형태:
```ts
export interface TurnRequest {
  kind: ConversationKind; scenario: Scenario | null; mode: 'home' | 'car';
  profile: string; history: HistoryItem[]; weakPhrases: { original: string; better: string }[];
  audioWav: Uint8Array; typedText?: string; topic?: string;
  mission?: Mission; achieved?: number[]; exchanges?: number;
}
```
`level`(연습 방식)과 `LEVEL_DESC` 삭제. `scenario`는 free에서 null.

buildSystemPrompt 내용 (스펙 6장):
- 공통 코치 규칙 7개를 영어로: 1:1 speaking coach / goal is starting fast and keeping going, not perfect grammar / aiLine at most 2 short sentences and exactly ONE question / if the learner answers in one sentence, do not change the subject: ask ONE follow-up (Why? What happened next? How did you feel? Can you give me an example?) until they have said 3-5 sentences on this topic / never correct grammar inside aiLine / priorities: starting to speak, one-sentence answers, adding reasons/examples, repeating the same easy words / when you teach a new expression, ask them to use it right away.
- `Student profile:` + profile 문자열.
- 필드 설명: transcript, aiLine, aiLineKo, hints(4단계 = 지금 aiLine 질문에 답하기 위한 keyword/phrase/starter/example, example은 짧고 쉬운 한 문장), sentenceCount, stuck(정의: 스펙 15-2의 경우들), newQuestion, newTopic, topic, correction(+ `major: true only if the error blocks the meaning`), pronunciation, command 목록(기존 그대로).
- kind=free: `Free talk. Ask about the learner's interests from the profile. Current topic: ${topic}. When this topic has 5 or more sentences, move to a new related question (set newTopic).`
- kind=roleplay: `Role-play: ${scenario.setupEn}` + 기존 목표·최소 대화 수 블록 그대로 + `Stay in role, but still use follow-up questions so the learner speaks in longer answers.`
- 차 모드 문구, 약점 표현 블록 유지.

- [ ] **Step 1: Write failing tests** (기존 level/LEVEL_DESC 단언 삭제):
  - `includes coach rules: one question, follow-ups to 3-5 sentences, no grammar correction in aiLine`
  - `includes the student profile text`
  - `free talk mentions the current topic and has no role-play or goals`
  - `role-play keeps goals and minimum exchanges and adds the follow-up rule`
  - `describes hints, stuck, newQuestion, newTopic and major corrections`
  - gemini.test.ts의 `req` 픽스처를 새 형태로(`kind: 'roleplay', profile: ''`)
- [ ] **Step 2: Run** `npx vitest run tests/ai` — FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** `npx vitest run tests/ai` — PASS
- [ ] **Step 5: Commit** `feat: coach system prompt with profile and conversation kind`

---

### Task 6: 경로, 첫 화면, 상황 목록, 세션 기록

**Files:**
- Modify: `src/ui/router.ts`, `src/ui/home.ts`, `src/main.ts`, `src/store/db.ts`, `src/ui/review.ts`
- Create: `src/ui/pick.ts`
- Test: `tests/ui/shell.test.ts`, `tests/ui/review.test.ts`, `tests/store/db.test.ts`

**Interfaces:**
- Produces — Route:
```ts
| { name: 'homeMode'; kind: ConversationKind; scenarioId?: string }
| { name: 'carMode'; kind: ConversationKind; scenarioId?: string }
| { name: 'pick'; kind: 'roleplay' }      // #/pick/roleplay
| { name: 'profile' }
```
  해시: `#/home/free`, `#/home/roleplay/<id>`, `#/car/free`, `#/car/roleplay/<id>`. 기존 `#/home/<id>`(free/roleplay가 아닌 두 번째 조각) → `{ kind: 'roleplay', scenarioId: id }`. `#/home/roleplay`(id 없음)·알 수 없는 상황은 main에서 `pick`으로 보낸다.
- `renderPick(root, db)` — 기존 home의 분류별 상황 카드(난이도 배지, 집/차 버튼)를 옮긴 것.
- 첫 화면 `renderHome`: 제목 `영어 말하기 코치`, nav `복습`/`프로필`/`설정`, 카드 두 개: `프리토킹`(설명 `관심 주제로 대화해요`, 버튼 집/차) · `롤플레이`(설명 `상황을 골라 연기해요`, 버튼 `상황 고르기` → `#/pick/roleplay`).
- `SessionRec.kind?: ConversationKind` (없으면 roleplay). `TurnRec`에 `sentenceCount?: number; stuck?: boolean; hintLevel?: number` 추가. DB 버전 변경 없음; 백업 검증은 새 선택 필드가 있어도 통과.
- review 제목: `missionTitle` → 없고 kind가 free면 `프리토킹` → 상황 제목. 목록에 프리토킹 세션은 `프리토킹 · <주제>` 형태(missionTitle에 주제 한국어를 저장하므로 `프리토킹 · ${missionTitle}`).

- [ ] **Step 1: Write failing tests**:
  - shell: `parses new home/car routes for free and roleplay`, `old #/home/<id> opens role-play`, `routeToHash round-trips`, `home shows 프리토킹 and 롤플레이 cards and a 프로필 link`, `pick page lists scenarios by category with level badges and no 자유 대화`
  - db: `saves session kind and new turn fields`, `backup with kind and turn fields imports`
  - review: `free talk session title shows 프리토킹 and the topic`
- [ ] **Step 2: Run** `npx vitest run tests/ui/shell.test.ts tests/ui/review.test.ts tests/store/db.test.ts` — FAIL
- [ ] **Step 3: Implement**. main.ts: homeMode/carMode에 `{ kind, scenario }`를 넘긴다 (free면 scenario null). Task 7·8 전까지 렌더 함수 시그니처는 Task 7·8의 Interfaces를 따른다.
- [ ] **Step 4: Run** 같은 명령 — PASS
- [ ] **Step 5: Commit** `feat: mode-first home screen, scenario picker and session kind`

---

### Task 7: 집 모드 코치 화면

**Files:**
- Modify: `src/ui/homeMode.ts`, `src/style.css`
- Test: `tests/ui/homeMode.test.ts`

**Interfaces:**
- Consumes: Task 1 `loadProfile`, `profileForPrompt`; Task 3 전체; Task 4 `pickFreeOpening`, `Mission.openingHints`; Task 5 `TurnRequest`
- Produces: `renderHomeMode(root: HTMLElement, deps: HomeModeDeps, opts: { kind: ConversationKind; scenario: Scenario | null }): Promise<void>`; `HomeModeDeps`에 `pickFree?: (interests: string, recent: string[]) => FreeOpening` (기본값 `pickFreeOpening`, 테스트 주입용)

동작:
- "연습 방식" 버튼 3개와 method 상태 삭제. 입력창은 `<details><summary>먼저 써 보기</summary><textarea/></details>`로 접고, 내용이 있으면 `typedText`로 보낸다.
- 시작: roleplay = 기존 `startMission` → 목표 카드 + 오프닝 + `startQuestion(mission.openingHints)`. free = `pickFree(profile.interests, 최근 free 세션 missionTitle 대신 topic 목록 — 이 화면에서 쓴 topic 배열)` → 주제 카드 `💬 ${topicKo}` + `이번 주제 문장 수: N` + 오프닝 + `startQuestion(opening.hints)`.
- 힌트 버튼(`힌트`, 모든 kind) → `nextHint` → hintBox에 라벨+텍스트: keyword `핵심 단어`, phrase `짧은 표현`, starter `이렇게 시작해 보세요`, example `예시 문장 (그대로 읽지 말고 내 상황에 맞게 바꿔 말해 보세요)`, tryAgain `한 번 더 말해 보세요. 이렇게 시작해 보세요`. 그 턴의 최대 단계(1~4)를 기억해 TurnRec.hintLevel로 저장.
- 음성 명령 `hint`도 같은 동작. `korean`은 aiLineKo를 hintBox에 보여 준다(기존 showHint 대체).
- 응답 후: `coach = afterTurn(coach, r)`. 빈 transcript(아무 말 없음)면 `countFail` 후 기존 안내. 사용자가 말했으면 hintBox 닫기. free는 r.topic이 있으면 주제 카드의 영어 주제를 갱신하고 문장 수 갱신.
- "•" 표시는 `r.correction?.major`일 때만.
- 롤플레이 완료 조건·난이도 평가는 기존 그대로. free는 완료 없음, 평가 없음(`finishMission` 호출 안 함), 세션 저장 시 `kind: 'free'`, `missionTitle: topicKo`, `scenarioId: 'free'`.
- 명령 `next`/`otherScenario`: roleplay는 기존, free는 새 주제(화면 다시 시작). `goal`: free면 `프리토킹에는 목표가 없어요. 편하게 이야기해요.`
- 종료 요약: 제목 `오늘의 피드백`(목표 달성 시 기존 🎉 문구). `keyCorrections(turns)`를 "꼭 고칠 것"으로(최대 2개, 각각 내가 한 말·더 자연스럽게·이유·듣기). 0개면 `의미 전달에 문제 없었어요. 잘했어요!`. 나머지 교정·발음은 `<details><summary>나머지 기록 더 보기</summary>`. 하단 버튼: roleplay `다음 목표`, free `다른 주제`.

- [ ] **Step 1: Write failing tests** (기존 method/suggestedReply 관련 테스트는 새 동작으로 바꾼다):
  - `no practice-method buttons; typing area is folded under 먼저 써 보기`
  - `hint before the first answer shows the opening keyword hint` (roleplay, AI 목표 실패 → 예비 목표여도 scenario.openingHints.keyword 표시)
  - `hint presses go keyword, phrase, starter, then 한 번 더 말해 보세요 without fails`
  - `after two empty recordings the 4th hint shows the example with the 바꿔 말해 보세요 guide`
  - `free talk shows the topic card, counts sentences, and never calls startMission or finishMission`
  - `free talk saves the session with kind free and the topic as title`
  - `mark dot appears only for major corrections`
  - `summary shows at most 2 major corrections and folds the rest`
  - `summary says 의미 전달에 문제 없었어요 when there is no major correction`
  - `goal command in free talk explains there are no goals`
  - `request carries kind, profile text and topic`
- [ ] **Step 2: Run** `npx vitest run tests/ui/homeMode.test.ts` — FAIL
- [ ] **Step 3: Implement** (+ 주제 카드·hintBox 라벨 스타일을 style.css에 기존 goals 카드 스타일과 맞춰 추가)
- [ ] **Step 4: Run** `npx vitest run tests/ui/homeMode.test.ts` — PASS
- [ ] **Step 5: Commit** `feat: coach home mode with staged hints, free talk and key corrections`

---

### Task 8: 차 모드 코치

**Files:**
- Modify: `src/session/carLoop.ts`, `src/ui/carMode.ts`, `src/session/phrases.ts`
- Test: `tests/session/carLoop.test.ts`, `tests/ui/carMode.test.ts`

**Interfaces:**
- Consumes: Task 3, Task 4 `pickFreeOpening`, Task 5 `TurnRequest`, Task 1 profile
- Produces:
  - `LoopCtx` + `{ kind: ConversationKind; profile: StudentProfile; pickFree?: (interests: string, recent: string[]) => FreeOpening }`, `ctx.scenario: Scenario | null`
  - `LoopState`: `suggestedReply` 제거, `kind`, `coach: CoachState`, `topic: FreeOpening | null`, `recentTopics: string[]` 추가. `createLoopState(kind, scenario, rate)`
  - `renderCarMode(root, deps, opts: { kind: ConversationKind; scenario: Scenario | null })` — 화면 제목: free는 `프리토킹`, roleplay는 상황 제목
  - KO 추가 (정확한 문구):
    - `hintKeyword: '핵심 단어예요.'`, `hintPhrase: '이런 표현을 써 보세요.'`, `hintStarter: '이렇게 시작해 보세요.'`
    - `hintExample: '예시 문장이에요. 그대로 읽지 말고 내 상황에 맞게 바꿔서 말해 보세요.'`
    - `hintTryAgain: '한 번 더 말해 보세요. 이렇게 시작해 보세요.'`
    - `freeIntro: '프리토킹을 시작할게요.'`, `newTopic: '다른 주제로 이야기해 볼게요.'`, `noGoalsFree: '프리토킹에는 목표가 없어요. 편하게 이야기해요.'`
    - `hintIntro` 삭제

동작:
- 시작: roleplay는 기존 beginMission(+ `coach = startQuestion(mission.openingHints)`). free는 `pickFree(profile.interests, st.recentTopics)` → `ko(freeIntro)` → `en(openingLine)`; 세션 저장 `kind: 'free'`, `scenarioId: 'free'`, `missionTitle: topicKo`; `coach = startQuestion(hints)`.
- `listen`이 `'idle'`을 돌려주면 `coach = countFail(coach)` (기존 idle 안내는 그대로).
- 명령 `hint`: `nextHint` → 종류별 KO 문구 `ko()` 후 텍스트 `en()`.
- 응답 처리 후 `coach = afterTurn(coach, r)`; TurnRec에 `sentenceCount`, `stuck`, `hintLevel` 저장.
- free: `missionComplete()`는 항상 false. `goal` → `ko(noGoalsFree)`. `next`/`otherScenario` → `ko(newTopic)` 후 세션 닫고(평가 없음) 새 주제로 시작. `stop`/종료/일시정지 시 세션 닫기에서 `finishMission`을 부르지 않는다. 차 화면의 그만 버튼(`closeMissionForQuit`)도 free면 평가 없이 닫는다.
- roleplay: 기존 동작 그대로.

- [ ] **Step 1: Write failing tests** (기존 suggestedReply 힌트 테스트 교체):
  - `hint command speaks keyword, then phrase, then starter with Korean labels`
  - `two idle timeouts count as fails so the 4th hint speaks the example guide`
  - `free talk starts with the free intro and a topic question, saves kind free`
  - `free talk never evaluates difficulty on stop, next or quit`
  - `goal command in free talk speaks the no-goals line`
  - `next in free talk speaks newTopic and starts another topic`
  - `request carries kind, profile text and topic`
  - carMode: `free talk car screen title is 프리토킹`
- [ ] **Step 2: Run** `npx vitest run tests/session/carLoop.test.ts tests/ui/carMode.test.ts` — FAIL
- [ ] **Step 3: Implement**
- [ ] **Step 4: Run** 같은 명령 — PASS
- [ ] **Step 5: Commit** `feat: coach car mode with spoken staged hints and free talk`

---

### Task 9: 전체 확인과 배포

**Files:**
- Modify: `public/sw.js` (`speaking-v7` → `speaking-v8`)

- [ ] **Step 1: Run** `npx vitest run` — 전부 PASS
- [ ] **Step 2: Run** `npx tsc --noEmit` — 오류 0
- [ ] **Step 3: Run** `npm run build` — 성공
- [ ] **Step 4: 브라우저 미리보기 확인** — 첫 화면 카드 2개, 프로필 화면 저장, 프리토킹 집 모드에서 주제 카드와 힌트 버튼 단계 표시, 롤플레이 상황 목록에 자유 대화 없음 (마이크·AI 호출은 확인 범위 밖)
- [ ] **Step 5: Commit** `chore: bump cache for coach stage 1`
- [ ] **Step 6: 배포** — 사용자 확인 후 `main`에 fast-forward 병합하고 push (GitHub Actions가 Pages에 배포). 배포 후 실제 번들에서 `프리토킹`, `핵심 단어` 문자열 확인.
