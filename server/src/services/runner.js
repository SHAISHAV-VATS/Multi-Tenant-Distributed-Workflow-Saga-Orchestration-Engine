import { Run, DeadLetter, SagaRecord } from '../models.js';
import { topologicalOrder, validateGraph } from './graph.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function attachSocket(io) { globalThis.workflowIO = io; }
function emit(tenantId, event, payload) { globalThis.workflowIO?.to(`tenant:${tenantId}`).emit(event, payload); }

async function performTask(node, { tenantId }) {
  const data = node.data || {};
  if (data.action === 'wait') await sleep(Math.min(Math.max(Number(data.delayMs) || 500, 0), 10_000));
  if (data.action === 'fail') throw new Error(data.message || 'Task configured to fail');
  if (data.action === 'transform') return { message: data.message || 'Demo transform complete' };

  if (['record-create', 'record-update', 'record-delete'].includes(data.action)) {
    const key = String(data.recordKey || '').trim();
    if (!key || key.length > 120) throw new Error('Record actions require a key of 1–120 characters');
    const existing = await SagaRecord.findOne({ tenantId, key });
    if (data.action === 'record-create') {
      if (existing) throw new Error(`Record "${key}" already exists`);
      await SagaRecord.create({ tenantId, key, value: data.recordValue ?? null });
      return { message: `Created record ${key}`, undo: { nodeId: node.id, action: 'record-create', recordKey: key, beforeExists: false } };
    }
    if (data.action === 'record-update') {
      await SagaRecord.findOneAndUpdate({ tenantId, key }, { $set: { value: data.recordValue ?? null } }, { upsert: true, new: true, setDefaultsOnInsert: true });
      return { message: `Updated record ${key}`, undo: { nodeId: node.id, action: 'record-update', recordKey: key, beforeExists: Boolean(existing), beforeValue: existing?.value ?? null } };
    }
    if (!existing) throw new Error(`Cannot delete missing record "${key}"`);
    await SagaRecord.deleteOne({ tenantId, key });
    return { message: `Deleted record ${key}`, undo: { nodeId: node.id, action: 'record-delete', recordKey: key, beforeExists: true, beforeValue: existing.value } };
  }
  return { message: data.message || `${data.label || 'Task'} completed` };
}

export async function applyCompensation(entry, tenantId) {
  const filter = { tenantId, key: entry.recordKey };
  if (entry.action === 'record-create') {
    await SagaRecord.deleteOne(filter);
    return `Removed record ${entry.recordKey}`;
  }
  if (entry.action === 'record-update') {
    if (entry.beforeExists) {
      await SagaRecord.findOneAndUpdate(filter, { $set: { value: entry.beforeValue } }, { upsert: true, new: true });
      return `Restored previous value for ${entry.recordKey}`;
    }
    await SagaRecord.deleteOne(filter);
    return `Removed newly created record ${entry.recordKey}`;
  }
  if (entry.action === 'record-delete') {
    await SagaRecord.findOneAndUpdate(filter, { $set: { value: entry.beforeValue } }, { upsert: true, new: true });
    return `Restored deleted record ${entry.recordKey}`;
  }
  throw new Error(`No compensation handler for ${entry.action}`);
}

export async function executeWorkflow({ workflow, tenantId, trigger = null }) {
  const validation = validateGraph(workflow.nodes, workflow.edges);
  if (!validation.valid) throw new Error(validation.errors.join(' '));
  const run = await Run.create({ tenantId, workflowId: workflow._id, workflowName: workflow.name, status: 'running', startedAt: new Date(), sagaJournal: [], trigger: trigger ? { eventId: trigger.eventId, type: trigger.type } : undefined });
  const order = topologicalOrder(workflow.nodes, workflow.edges);
  const completed = [];
  const log = async (nodeId, level, message) => {
    const entry = { at: new Date(), nodeId, level, message };
    run.logs.push(entry); await run.save();
    emit(tenantId, 'run:log', { runId: String(run._id), ...entry });
  };
  emit(tenantId, 'run:started', { runId: String(run._id), workflowName: workflow.name });
  try {
    for (const node of order) {
      const retries = Math.min(Math.max(Number(node.data?.retries ?? 2), 0), 5);
      let attempt = 0; let succeeded = false;
      emit(tenantId, 'node:status', { runId: String(run._id), nodeId: node.id, status: 'running' });
      while (attempt <= retries && !succeeded) {
        try {
          attempt++;
          await log(node.id, 'info', `Attempt ${attempt}/${retries + 1}: ${node.data?.label || node.id}`);
          const result = await performTask(node, { tenantId });
          succeeded = true; completed.push(node);
          if (result?.undo) {
            run.sagaJournal.push(result.undo);
            await run.save();
          }
          run.completedNodeIds.push(node.id); await run.save();
          await log(node.id, 'success', result?.message || 'Task succeeded');
          emit(tenantId, 'node:status', { runId: String(run._id), nodeId: node.id, status: 'completed' });
        } catch (error) {
          await log(node.id, 'error', error.message);
          if (attempt <= retries) {
            const delay = Math.min(500 * (2 ** (attempt - 1)), 8000);
            await log(node.id, 'warning', `Retrying in ${delay} ms (exponential backoff)`);
            await sleep(delay);
          } else {
            await DeadLetter.create({ tenantId, runId: String(run._id), workflowId: String(workflow._id), nodeId: node.id, taskLabel: node.data?.label || node.id, error: error.message, attempts: attempt });
            throw error;
          }
        }
      }
    }
    run.status = 'completed'; run.finishedAt = new Date(); await run.save();
    emit(tenantId, 'run:finished', { runId: String(run._id), status: run.status });
    return run;
  } catch (error) {
    run.status = 'failed'; run.error = error.message; await run.save();
    await log('saga', 'warning', `Workflow failed: ${error.message}. Starting compensation in reverse order.`);
    let attempted = 0; let succeeded = 0;
    for (const entry of [...run.sagaJournal].reverse()) {
      const node = completed.find((item) => item.id === entry.nodeId);
      if (node?.data?.compensation === 'none') continue;
      attempted++;
      try {
        const message = await applyCompensation(entry, tenantId);
        entry.compensated = true;
        await log(entry.nodeId, 'compensation', message);
        emit(tenantId, 'node:status', { runId: String(run._id), nodeId: entry.nodeId, status: 'compensated' });
        succeeded++;
      } catch (compError) {
        entry.compensationError = compError.message;
        await log(entry.nodeId, 'error', `Compensation failed: ${compError.message}`);
        emit(tenantId, 'node:status', { runId: String(run._id), nodeId: entry.nodeId, status: 'compensation-failed' });
      }
      await run.save();
    }
    if (attempted > 0 && succeeded === attempted) run.status = 'compensated';
    else if (attempted > 0 && succeeded > 0) run.status = 'compensation-partial';
    run.finishedAt = new Date(); await run.save();
    emit(tenantId, 'run:finished', { runId: String(run._id), status: run.status, error: error.message });
    return run;
  }
}
