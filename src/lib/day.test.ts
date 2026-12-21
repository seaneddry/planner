import test from 'node:test';
import assert from 'node:assert/strict';
import { clip, factsText, fallback, isEmpty } from '../../supabase/functions/planner-day/facts.ts';

const base = { day: '2026-08-15', ongoing: false, note: '', habits: [], events: [], tasks: [] };

test('a day with nothing on it is empty', () => {
  assert.equal(isEmpty(base), true);
  assert.equal(isEmpty({ ...base, note: '  ' }), true);
  assert.equal(isEmpty({ ...base, tasks: ['x'] }), false);
});

test('facts name the day and mark today as in progress', () => {
  assert.match(factsText(base), /Saturday,? 15 August/);
  assert.match(factsText({ ...base, ongoing: true }), /still in progress/);
});

test('long summaries are cut at a sentence, or a word', () => {
  assert.equal(clip('Short **one**.'), 'Short one.');
  const long = clip(`${'You had a lovely long day out by the sea with friends today. '.repeat(4)}`);
  assert.ok(long.length <= 150 && long.endsWith('.'));
  const words = clip('word '.repeat(60));
  assert.ok(words.length <= 150 && words.endsWith('word…'));
});

test('fallback uses the facts', () => {
  const f = fallback({ ...base, habits: [{ name: 'Mood', value: 'Happy' }, { name: 'Gym', value: 'done' }], events: [{ title: 'Badminton', time: '20:00' }], tasks: ['a', 'b'] });
  assert.equal(f, 'Badminton. Mood: Happy, Gym. 2 tasks done.');
});
