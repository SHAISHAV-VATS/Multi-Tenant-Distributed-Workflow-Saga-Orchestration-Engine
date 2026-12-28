import test from 'node:test';
import assert from 'node:assert/strict';
import { compareCondition } from '../src/services/graph.js';

test('condition operators evaluate supported values', () => {
  assert.equal(compareCondition('paid', 'equals', 'paid'), true);
  assert.equal(compareCondition('pending', 'not-equals', 'paid'), true);
  assert.equal(compareCondition(9, 'greater-than', 4), true);
  assert.equal(compareCondition(2, 'less-than', 4), true);
  assert.equal(compareCondition(['a','b'], 'contains', 'b'), true);
  assert.equal(compareCondition(null, 'exists', null), false);
  assert.equal(compareCondition('yes', 'truthy'), true);
});
