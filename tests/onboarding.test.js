// 入口のパターン（状況に近いもの）：選んだときに On で並ぶ項目と、Off で足して並べる項目
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { PERSONAS, personaPicks, sampleState } from '../app/js/onboarding.js';
import { candidates } from '../app/js/intake.js';

test('パターン：そのパターンの候補は全部 On、ほかに並べる項目は Off', () => {
  for (const p of PERSONAS) {
    const { list, picks } = personaPicks(p);
    const ids = list.map(t => t.id);
    assert.equal(new Set(ids).size, ids.length, `${p.key}: 同じ項目が2回並ばない`);
    for (const t of candidates(p.answers)) assert.equal(picks[t.id], true, `${p.key}: ${t.id} は On`);
    assert.ok(list.some(t => picks[t.id] === false), `${p.key}: Off で並べる項目がある`);
  }
});

test('パターン：ふるさと納税を Off で足しても、会社員の「住民税の決定通知」は落ちない', () => {
  const { picks } = personaPicks(PERSONAS.find(p => p.key === 'employee-rent'));
  assert.equal(picks['resident-tax-notice-employee'], true);
  assert.equal(picks['furusato-deadline'], false);
  assert.equal(picks['car-tax'], false);
});

test('パターン：自営業は個人事業の項目、副業は確定申告（所得税）を On', () => {
  const self = personaPicks(PERSONAS.find(p => p.key === 'self')).picks;
  for (const id of ['tax-return-self', 'business-tax', 'nhi-notice-self']) assert.equal(self[id], true, id);
  assert.equal(self['year-end-adjustment'], undefined);
  const side = personaPicks(PERSONAS.find(p => p.key === 'side')).picks;
  assert.equal(side['tax-return-self'], true);
  assert.equal(side['tax-return-employee'], undefined);
});

test('画面説明の見本：項目が入っていて、初回扱いではない', () => {
  const s = sampleState('2026-12-14');
  assert.equal(s.profile.done, true);
  assert.ok(s.items.length >= 10);
  assert.equal(s.items.find(i => i.templateId === 'car-tax').amount, 30500);
});
