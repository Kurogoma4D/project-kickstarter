import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Generator, deepEqual } from '../src/gen.mjs';
import { fromItf, stepOf } from '../src/itf.mjs';
import { matchesGlob } from '../src/glob.mjs';

const types = [
  { name: 'Spec.A.Coupon', kind: 'inductive', ctors: [
    { name: 'none', fields: [] },
    { name: 'percent', fields: [{ name: 'rate', type: 'nat' }] },
  ] },
  { name: 'Spec.A.Input', kind: 'structure', fields: [
    { name: 'subtotal', type: 'nat' },
    { name: 'coupon', type: { ref: 'Spec.A.Coupon' } },
    { name: 'tags', type: { list: 'string' } },
  ] },
];

test('generator follows the Lean JSON encoding and the ranges', () => {
  const g = new Generator(types, { 'Input.subtotal': { min: 10, max: 20 }, 'Coupon.percent.rate': { max: 5 } }, 7);
  for (let i = 0; i < 200; i++) {
    const v = g.ofType('Spec.A.Input');
    assert.ok(v.subtotal >= 10 && v.subtotal <= 20);
    assert.ok(Array.isArray(v.tags));
    if (typeof v.coupon === 'string') assert.equal(v.coupon, 'none');
    else assert.ok(v.coupon.percent.rate >= 0 && v.coupon.percent.rate <= 5);
  }
});

test('generator is deterministic for a seed', () => {
  const a = new Generator(types, {}, 42);
  const b = new Generator(types, {}, 42);
  assert.deepEqual(a.ofType('Spec.A.Input'), b.ofType('Spec.A.Input'));
});

test('ITF values become plain JSON', () => {
  const state = {
    '#meta': { index: 1 },
    'mbt::actionTaken': 'place',
    'mbt::nondetPicks': { amount: { tag: 'Some', value: { '#bigint': '5' } }, other: { tag: 'None', value: { '#tup': [] } } },
    status: { tag: 'Placed', value: { '#tup': [] } },
    items: { '#set': [{ '#bigint': '2' }, { '#bigint': '1' }] },
    total: { '#bigint': '5' },
  };
  assert.deepEqual(fromItf(state), { status: 'Placed', items: [1, 2], total: 5 });
  assert.deepEqual(stepOf(state), { action: 'place', args: { amount: 5 } });
});

test('deepEqual ignores key order and null fields', () => {
  assert.ok(deepEqual({ a: 1, b: null, c: [1, { d: 2 }] }, { c: [1, { d: 2 }], a: 1 }));
  assert.ok(!deepEqual({ a: 1 }, { a: 2 }));
});

test('globs', () => {
  assert.ok(matchesGlob('impl/ts/src/a/b.ts', ['impl/ts/src/**/*.ts']));
  assert.ok(matchesGlob('impl/ts/src/b.ts', ['impl/ts/src/**/*.ts']));
  assert.ok(!matchesGlob('impl/ts/test/b.ts', ['impl/ts/src/**/*.ts']));
});
