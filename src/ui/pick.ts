import { CATEGORY_LABEL, SCENARIOS, type Category } from '../scenarios';
import type { Db } from '../store/db';
import { h, mount } from './dom';
import { routeToHash } from './router';

const ORDER: Category[] = ['daily', 'travel', 'business'];

export async function renderPick(root: HTMLElement, db: Db): Promise<void> {
  const levels = new Map((await db.listProgress()).map((p) => [p.scenarioId, p.level]));
  const sections = ORDER.map((cat) =>
    h(
      'section',
      { className: 'category' },
      h('h2', {}, CATEGORY_LABEL[cat]),
      ...SCENARIOS.filter((s) => s.category === cat).map((s) =>
        h(
          'div',
          { className: 'card', 'data-scenario': s.id },
          h('div', { className: 'card-title' }, s.titleKo, ' ', h('span', { className: 'badge' }, `${levels.get(s.id) ?? 1}단계`)),
          h(
            'div',
            { className: 'card-actions' },
            h('a', { href: routeToHash({ name: 'homeMode', kind: 'roleplay', scenarioId: s.id }), className: 'btn' }, '집에서 연습'),
            h('a', { href: routeToHash({ name: 'carMode', kind: 'roleplay', scenarioId: s.id }), className: 'btn car' }, '차에서 연습'),
          ),
        ),
      ),
    ),
  );
  mount(root, h('header', {}, h('a', { href: '#/' }, '← 홈'), h('h1', {}, '상황 고르기')), ...sections);
}
