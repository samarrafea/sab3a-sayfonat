import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moderateText, ChatGuard } from '../server/src/moderation';

test('clean Arabic and English messages pass untouched', () => {
  for (const m of ['يلا نلعب سبع سيفونات!', 'كسرت الصف بالكرة', 'جيب البكس', 'pass me the ball', 'عاشت ايدك']) {
    const r = moderateText(m);
    assert.equal(r.flagged, false, m);
    assert.equal(r.shown, m);
  }
});

test('profanity and insults are masked even with evasion tricks', () => {
  for (const m of ['you are stupid', 'STUUUUPID', 'انت غبيييي', 'يا حمار', 'f.u.c.k', 'sh1t', 'غَبِيّ']) {
    const r = moderateText(m);
    assert.ok(r.categories.length > 0, m);
    assert.notEqual(r.shown, m, m);
  }
});

test('threats and harassment are blocked and flagged', () => {
  for (const m of ['i will kill you', 'راح اقتلك', 'kill yourself', 'روح موت']) {
    const r = moderateText(m);
    assert.equal(r.flagged, true, m);
    assert.ok(r.shown.includes('⚠️'), m);
  }
});

test('personal info and links are hidden', () => {
  const r = moderateText('call me 0770 123 4567 or a@b.com www.x.com');
  assert.ok(!r.shown.includes('0770'));
  assert.ok(!r.shown.includes('a@b.com'));
  assert.ok(r.categories.includes('personal_info'));
  assert.ok(r.categories.includes('link'));
});

test('flood and duplicate detection', () => {
  const g = new ChatGuard();
  assert.equal(g.check(1, 'hi', 0).ok, true);
  assert.equal(g.check(1, 'hi', 100).ok, true);
  assert.equal(g.check(1, 'hi', 200).ok, false);
  for (let i = 0; i < 3; i++) g.check(2, 'msg' + i, i);
  for (let i = 3; i < 6; i++) g.check(2, 'msg' + i, i);
  assert.equal(g.check(2, 'another', 10).ok, false);
});
