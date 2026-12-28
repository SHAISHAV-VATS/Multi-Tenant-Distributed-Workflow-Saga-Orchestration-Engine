import test from 'node:test';
import assert from 'node:assert/strict';
import { validateGraph, topologicalOrder } from '../src/services/graph.js';

test('conditional graph requires explicit TRUE and FALSE routes', () => {
  const nodes = [{ id: 'if', data: { action: 'condition' } }, { id: 'yes' }, { id: 'no' }];
  assert.equal(validateGraph(nodes, [{ source: 'if', target: 'yes', label: 'true' }]).valid, false);
  assert.equal(validateGraph(nodes, [{ source: 'if', target: 'yes', label: 'true' }, { source: 'if', target: 'no', label: 'false' }]).valid, true);
});

test('topological ordering keeps both conditional branches in a DAG order', () => {
  const nodes = [{ id: 'start' }, { id: 'if', data: { action: 'condition' } }, { id: 'yes' }, { id: 'no' }];
  const edges = [{ source: 'start', target: 'if' }, { source: 'if', target: 'yes', label: 'true' }, { source: 'if', target: 'no', label: 'false' }];
  assert.deepEqual(topologicalOrder(nodes, edges).map(x => x.id), ['start', 'if', 'yes', 'no']);
});

test('external actions require HTTPS endpoints and compensation endpoint', () => {
  const node = { id: 'hook', data: { action: 'webhook', requestUrl: 'http://127.0.0.1/hook' } };
  assert.equal(validateGraph([node], []).valid, false);
  node.data.requestUrl = 'https://example.com/hook'; node.data.compensation = 'http';
  assert.equal(validateGraph([node], []).valid, false);
  node.data.compensationUrl = 'https://example.com/undo';
  assert.equal(validateGraph([node], []).valid, true);
});
