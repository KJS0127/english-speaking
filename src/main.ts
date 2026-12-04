import './style.css';
import { openMic } from './audio/mic';
import { speak, stopSpeaking, unlockSpeech } from './audio/speaker';
import { sendTurn } from './ai/gemini';
import { generateMission } from './ai/mission';
import { finishMission, startMission, type RunnerDeps } from './session/missionRunner';
import { findScenario } from './scenarios';
import { openDb } from './store/db';
import { renderCarMode } from './ui/carMode';
import { renderHome } from './ui/home';
import { renderPick } from './ui/pick';
import { renderHomeMode } from './ui/homeMode';
import { renderProfile } from './ui/profile';
import { renderReview } from './ui/review';
import { navigate, onRoute } from './ui/router';
import { renderSettings } from './ui/settings';

async function boot() {
  const root = document.getElementById('app')!;
  const db = await openDb();
  const send = (req: Parameters<typeof sendTurn>[0], key: string, signal?: AbortSignal) =>
    sendTurn(req, key, fetch, signal);
  const wakeLock = 'wakeLock' in navigator ? (navigator as any).wakeLock : undefined;
  const runner: RunnerDeps = {
    db,
    generate: async (s, d, recent, signal) =>
      generateMission(s, d, recent, (await db.getSetting<string>('apiKey')) ?? '', fetch, signal),
  };
  const missions = {
    startMission: (s: Parameters<typeof startMission>[1], signal?: AbortSignal) => startMission(runner, s, signal),
    finishMission: (id: string, o: Parameters<typeof finishMission>[2]) => finishMission(runner, id, o),
  };

  onRoute((r) => {
    window.scrollTo(0, 0);
    switch (r.name) {
      case 'settings':
        void renderSettings(root, db);
        break;
      case 'profile':
        void renderProfile(root, db);
        break;
      case 'pick':
        void renderPick(root, db);
        break;
      case 'homeMode':
      case 'carMode': {
        const scenario = r.scenarioId ? findScenario(r.scenarioId) ?? null : null;
        if (r.kind === 'roleplay' && !scenario) return navigate({ name: 'pick', kind: 'roleplay' });
        const opts = { kind: r.kind, scenario };
        if (r.name === 'homeMode') {
          void renderHomeMode(root, { db, mic: openMic, send, speak, unlock: unlockSpeech, stopSpeaking, ...missions }, opts);
        } else {
          void renderCarMode(root, { db, mic: openMic, send, speak, unlock: unlockSpeech, stopSpeaking, wakeLock, ...missions }, opts);
        }
        break;
      }
      case 'review':
        void renderReview(root, { db, speak }, r.sessionId);
        break;
      default:
        void renderHome(root, db);
    }
  });

  if ('serviceWorker' in navigator && location.protocol === 'https:') {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }
}

void boot();
