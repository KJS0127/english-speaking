import type { Db } from '../store/db';
import { h, mount } from './dom';
import { navigate, routeToHash } from './router';

export async function renderHome(root: HTMLElement, db: Db): Promise<void> {
  if (!(await db.getSetting<string>('apiKey'))) {
    navigate({ name: 'settings' });
    return;
  }
  mount(
    root,
    h(
      'header',
      {},
      h('h1', {}, '영어 말하기 코치'),
      h('nav', {}, h('a', { href: '#/review' }, '복습'), h('a', { href: '#/profile' }, '프로필'), h('a', { href: '#/settings' }, '설정')),
    ),
    h(
      'div',
      { className: 'card', 'data-mode': 'free' },
      h('div', { className: 'card-title' }, '프리토킹'),
      h('p', { className: 'hint' }, '관심 주제로 대화해요'),
      h(
        'div',
        { className: 'card-actions' },
        h('a', { href: routeToHash({ name: 'homeMode', kind: 'free' }), className: 'btn' }, '집에서 연습'),
        h('a', { href: routeToHash({ name: 'carMode', kind: 'free' }), className: 'btn car' }, '차에서 연습'),
      ),
    ),
    h(
      'div',
      { className: 'card', 'data-mode': 'roleplay' },
      h('div', { className: 'card-title' }, '롤플레이'),
      h('p', { className: 'hint' }, '상황을 골라 연기해요'),
      h('div', { className: 'card-actions' }, h('a', { href: routeToHash({ name: 'pick', kind: 'roleplay' }), className: 'btn' }, '상황 고르기')),
    ),
  );
}
