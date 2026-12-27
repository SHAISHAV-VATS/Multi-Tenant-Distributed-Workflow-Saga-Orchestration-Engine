import test from 'node:test';
import assert from 'node:assert/strict';
import { topologicalOrder, validateGraph } from '../src/services/graph.js';

const nodes = [{ id: 'a' }, { id: 'b' }, { id: 'c' }];

test('accepts a valid directed acyclic graph', () => {
  assert.deepEqual(validateGraph(nodes, [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'c' }
  ]), { valid: true, errors: [] });
});

test('rejects an empty workflow', () => {
  assert.equal(validateGraph([], []).valid, false);
});

test('rejects a connection to a missing node', () => {
  const result = validateGraph(nodes, [{ source: 'a', target: 'missing' }]);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(' '), /missing node/i);
});

test('rejects cycles', () => {
  const result = validateGraph(nodes, [
    { source: 'a', target: 'b' },
    { source: 'b', target: 'c' },
    { source: 'c', target: 'a' }
  ]);
  assert.equal(result.valid, false);
  assert.match(result.errors.join(' '), /loop detected/i);
});

test('rejects malformed graph payloads without throwing', () => {
  assert.equal(validateGraph(null, []).valid, false);
  assert.equal(validateGraph(nodes, [null]).valid, false);
});

test('returns nodes in dependency order', () => {
  const result = topologicalOrder(nodes, [
    { source: 'a', target: 'c' },
    { source: 'b', target: 'c' }
  ]);
  assert.deepEqual(result.map((node) => node.id).slice(-1), ['c']);
  assert.deepEqual(new Set(result.map((node) => node.id)), new Set(['a', 'b', 'c']));
});
