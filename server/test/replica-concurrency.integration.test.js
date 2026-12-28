import test from 'node:test';
import assert from 'node:assert/strict';
import mongoose from 'mongoose';
import { Workflow, Run, SagaRecord, DeadLetter } from '../src/models.js';
import { executeWorkflow } from '../src/services/runner.js';

const uri = process.env.MONGO_RS_TEST_URI;
test('replica-set Change Streams and concurrent workflow execution', { skip: !uri }, async (t) => {
  await mongoose.connect(uri);
  await Workflow.createCollection().catch(() => {});
  const tenantId = `integration_${Date.now()}`;
  const stream = Workflow.watch([], { fullDocument: 'updateLookup' });
  t.after(async () => { await stream.close(); await Workflow.deleteMany({ tenantId }); await Run.deleteMany({ tenantId }); await SagaRecord.deleteMany({ tenantId }); await DeadLetter.deleteMany({ tenantId }); await mongoose.disconnect(); });
  const seen = new Promise((resolve, reject) => { const timer = setTimeout(() => reject(new Error('Change Stream did not deliver insert within 5 seconds')), 5000); stream.once('change', change => { clearTimeout(timer); resolve(change); }); });
  const wf = await Workflow.create({ tenantId, name: 'change-stream-probe', nodes: [{ id: 'one', data: { action: 'log', label: 'Probe' } }], edges: [] });
  const change = await seen; assert.equal(change.operationType, 'insert'); assert.equal(String(change.documentKey._id), String(wf._id));
  const makeWorkflow = (suffix) => ({ _id: new mongoose.Types.ObjectId(), name: `parallel-${suffix}`, nodes: [{ id: 'create', data: { action: 'record-create', recordKey: `parallel-${suffix}`, recordValue: { ok: true }, retries: 0 } }], edges: [] });
  const results = await Promise.all([executeWorkflow({ workflow: makeWorkflow('a'), tenantId }), executeWorkflow({ workflow: makeWorkflow('b'), tenantId })]);
  assert.deepEqual(results.map(r => r.status), ['completed', 'completed']);
  assert.equal(await SagaRecord.countDocuments({ tenantId }), 2);

  const branchWorkflow = { _id: new mongoose.Types.ObjectId(), name: 'if-else-integration', nodes: [
    { id: 'condition', data: { action: 'condition', conditionPath: 'input.status', conditionOperator: 'equals', conditionValue: 'paid', retries: 0 } },
    { id: 'paid-path', data: { action: 'log', label: 'Paid branch', retries: 0 } },
    { id: 'other-path', data: { action: 'log', label: 'Other branch', retries: 0 } }
  ], edges: [
    { id: 'true-edge', source: 'condition', target: 'paid-path', label: 'true' },
    { id: 'false-edge', source: 'condition', target: 'other-path', label: 'false' }
  ] };
  const branchRun = await executeWorkflow({ workflow: branchWorkflow, tenantId, trigger: { type: 'integration', payload: { status: 'paid' } } });
  assert.equal(branchRun.status, 'completed'); assert.deepEqual(branchRun.completedNodeIds, ['condition', 'paid-path']);

  const rollbackWorkflow = { _id: new mongoose.Types.ObjectId(), name: 'rollback-integration', nodes: [
    { id: 'make-record', data: { action: 'record-create', recordKey: 'rollback-check', recordValue: { temporary: true }, retries: 0 } },
    { id: 'intentional-failure', data: { action: 'fail', message: 'integration failure', retries: 1, retryDelayMs: 100 } }
  ], edges: [{ id: 'rollback-edge', source: 'make-record', target: 'intentional-failure' }] };
  const rollbackRun = await executeWorkflow({ workflow: rollbackWorkflow, tenantId });
  assert.equal(rollbackRun.status, 'compensated');
  assert.equal(await SagaRecord.countDocuments({ tenantId, key: 'rollback-check' }), 0);
  const dlqItem = await DeadLetter.findOne({ tenantId, runId: String(rollbackRun._id) });
  assert.equal(dlqItem.attempts, 2); assert.equal(dlqItem.status, 'open');
});
