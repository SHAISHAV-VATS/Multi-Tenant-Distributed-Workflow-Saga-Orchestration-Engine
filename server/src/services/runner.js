import { Run, DeadLetter } from '../models.js';
import { topologicalOrder, validateGraph } from './graph.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

export function attachSocket(io) { globalThis.workflowIO = io; }
function emit(tenantId, event, payload) { globalThis.workflowIO?.to(`tenant:${tenantId}`).emit(event, payload); }

async function performTask(node) {
  const data = node.data || {};
  if (data.action === 'wait') await sleep(Math.min(Math.max(Number(data.delayMs) || 500, 0), 10_000));
  if (data.action === 'fail') throw new Error(data.message || 'Task configured to fail');
  if (data.action === 'transform') return { transformed: true, message: data.message || 'Demo transform complete' };
  return { message: data.message || `${data.label || 'Task'} completed` };
}

export async function executeWorkflow({ workflow, tenantId }) {
  const validation = validateGraph(workflow.nodes, workflow.edges);
  if (!validation.valid) throw new Error(validation.errors.join(' '));
  const run = await Run.create({ tenantId, workflowId: workflow._id, workflowName: workflow.name, status: 'running', startedAt: new Date() });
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
          const result = await performTask(node);
          succeeded = true; completed.push(node);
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
    let compensationCount = 0;
    for (const node of completed.reverse()) {
      if (node.data?.compensation === 'none') continue;
      try {
        await log(node.id, 'compensation', `Compensation executed for ${node.data?.label || node.id}`);
        emit(tenantId, 'node:status', { runId: String(run._id), nodeId: node.id, status: 'compensated' });
        compensationCount++;
      } catch (compError) { await log(node.id, 'error', `Compensation failed: ${compError.message}`); }
    }
    if (compensationCount) run.status = 'compensated';
    run.finishedAt = new Date(); await run.save();
    emit(tenantId, 'run:finished', { runId: String(run._id), status: run.status, error: error.message });
    return run;
  }
}
