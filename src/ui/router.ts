import type { ConversationKind } from '../ai/schema';

export type Route =
  | { name: 'home' }
  | { name: 'settings' }
  | { name: 'profile' }
  | { name: 'homeMode'; kind: ConversationKind; scenarioId?: string }
  | { name: 'carMode'; kind: ConversationKind; scenarioId?: string }
  | { name: 'pick'; kind: 'roleplay' }
  | { name: 'review'; sessionId?: string };

const modePath = (kind: ConversationKind, scenarioId?: string) =>
  scenarioId ? `${kind}/${encodeURIComponent(scenarioId)}` : kind;

export function routeToHash(r: Route): string {
  switch (r.name) {
    case 'home':
      return '#/';
    case 'settings':
      return '#/settings';
    case 'profile':
      return '#/profile';
    case 'homeMode':
      return `#/home/${modePath(r.kind, r.scenarioId)}`;
    case 'carMode':
      return `#/car/${modePath(r.kind, r.scenarioId)}`;
    case 'pick':
      return '#/pick/roleplay';
    case 'review':
      return r.sessionId ? `#/review/${encodeURIComponent(r.sessionId)}` : '#/review';
  }
}

export function parseRoute(hash: string): Route {
  const parts = hash.replace(/^#\/?/, '').split('/').filter(Boolean).map(decodeURIComponent);
  const [a, b, c] = parts;
  if (a === 'settings' && !b) return { name: 'settings' };
  if (a === 'profile' && !b) return { name: 'profile' };
  if (a === 'pick' && b === 'roleplay' && !c) return { name: 'pick', kind: 'roleplay' };
  if ((a === 'home' || a === 'car') && b) {
    const name = a === 'home' ? 'homeMode' : 'carMode';
    if ((b === 'free' || b === 'free-talk') && !c) return { name, kind: 'free' };
    if (b === 'roleplay') return c ? { name, kind: 'roleplay', scenarioId: c } : { name, kind: 'roleplay' };
    if (!c) return { name, kind: 'roleplay', scenarioId: b }; // legacy #/home/<scenarioId>
  }
  if (a === 'review') return b ? { name: 'review', sessionId: b } : { name: 'review' };
  return { name: 'home' };
}

export function navigate(r: Route): void {
  location.hash = routeToHash(r);
}

export function onRoute(render: (r: Route) => void): void {
  const run = () => render(parseRoute(location.hash));
  window.addEventListener('hashchange', run);
  run();
}
