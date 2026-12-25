import test from 'node:test';
import assert from 'node:assert/strict';
import { arrange, moveTo } from './packing.ts';

const entry = (text: string, section: string | null, sort: number, done = false) => ({
  id: text, list_id: 'l', text, section, sort, done, created_at: `2026-12-0${sort + 1}T00:00:00Z`,
});
const rows = [entry('socks', 'Clothes', 0, true), entry('Shirts', 'Clothes', 1), entry('belt', 'Clothes', 2), entry('Cable', 'Tech', 0), entry('Passport', null, 0)];
const view = (r: ReturnType<typeof arrange>) => r.map(([s, l]) => `${s}:${l.map((e) => e.text).join(',')}`);

test('custom keeps the hand-made order, sections A to Z until moved', () => {
  assert.deepEqual(view(arrange(rows, 'custom', [])), [':Passport', 'Clothes:socks,Shirts,belt', 'Tech:Cable']);
  assert.deepEqual(view(arrange(rows, 'custom', ['Tech', ''])), ['Tech:Cable', ':Passport', 'Clothes:socks,Shirts,belt']);
});

test('the other sorts order the items', () => {
  const clothes = (by: Parameters<typeof arrange>[1]) => view(arrange(rows, by, [])).find((s) => s.startsWith('Clothes'));
  assert.equal(clothes('az'), 'Clothes:belt,Shirts,socks');
  assert.equal(clothes('za'), 'Clothes:socks,Shirts,belt');
  assert.equal(clothes('unpacked'), 'Clothes:Shirts,belt,socks');
  assert.equal(clothes('newest'), 'Clothes:belt,Shirts,socks');
});

test('moveTo moves both ways', () => {
  assert.deepEqual(moveTo(['a', 'b', 'c'], 0, 2), ['b', 'c', 'a']);
  assert.deepEqual(moveTo(['a', 'b', 'c'], 2, 0), ['c', 'a', 'b']);
});
