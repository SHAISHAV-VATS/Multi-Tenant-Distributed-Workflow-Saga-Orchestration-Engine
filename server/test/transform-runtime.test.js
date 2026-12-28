import test from 'node:test';
import assert from 'node:assert/strict';
import { runTransform, validateTransform } from '../src/services/transform-runtime.js';
test('runs allow-listed transformations in worker', async () => {
  const result = await runTransform({ name: '  flowSaga ', count: 3 }, [{ op: 'trim', path: 'name' }, { op: 'uppercase', path: 'name' }, { op: 'add', path: 'count', value: 2 }]);
  assert.deepEqual(result, { name: 'FLOWSAGA', count: 5 });
});
test('rejects unknown operations and excessive steps', () => {
  assert.throws(() => validateTransform({}, [{ op: 'eval' }]), /Unsupported/);
  assert.throws(() => validateTransform({}, Array(51).fill({ op: 'trim' })), /50/);
});
test('rejects oversized input', () => assert.throws(() => validateTransform('x'.repeat(300000), []), /256 KB/));
