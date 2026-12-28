import dns from 'node:dns/promises';
import net from 'node:net';
import { Run, DeadLetter, SagaRecord } from '../models.js';
import { validateGraph, topologicalOrder, getContextPath, compareCondition } from './graph.js';
import { runTransform } from './transform-runtime.js';

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
export function attachSocket(io) { globalThis.workflowIO = io; }
function emit(tenantId, event, payload) { globalThis.workflowIO?.to(`tenant:${tenantId}`).emit(event, payload); }
function isPrivateAddress(address) {
  if (address.toLowerCase().startsWith('::ffff:')) { const mapped = address.slice(7); if (net.isIPv4(mapped)) return isPrivateAddress(mapped); }
  if (net.isIPv4(address)) { const [a,b] = address.split('.').map(Number); return a===10 || a===127 || a===0 || (a===169&&b===254) || (a===172&&b>=16&&b<=31) || (a===192&&b===168) || a>=224; }
  if (net.isIPv6(address)) return address === '::1' || address.startsWith('fc') || address.startsWith('fd') || address.startsWith('fe80:') || address === '::';
  return true;
}
async function safeFetch(rawUrl, options = {}) {
  const url = new URL(rawUrl);
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) throw new Error('Outbound URL must use HTTP(S) and cannot contain credentials');
  if (['localhost', 'localhost.', 'metadata.google.internal'].includes(url.hostname.toLowerCase())) throw new Error('Outbound host is not permitted');
  if (options.body && Buffer.byteLength(String(options.body)) > 256 * 1024) throw new Error('Outbound request body exceeds 256 KB');
  const addresses = net.isIP(url.hostname) ? [{ address: url.hostname }] : await dns.lookup(url.hostname, { all: true });
  if (!addresses.length || addresses.some((x) => isPrivateAddress(x.address))) throw new Error('Outbound request blocked: private or local network targets are not allowed');
  const controller = new AbortController(); const timer = setTimeout(() => controller.abort(), 8000);
  try {
    const response = await fetch(url, { ...options, redirect: 'error', signal: controller.signal });
    const reader = response.body?.getReader(); let body = ''; let bytes = 0;
    if (reader) { while (true) { const { done, value } = await reader.read(); if (done) break; bytes += value.byteLength; if (bytes > 1024 * 1024) { controller.abort(); throw new Error('External response exceeds 1 MB'); } body += new TextDecoder().decode(value, { stream: true }); } }
    return { response, body };
  } catch (error) { if (error.name === 'AbortError') throw new Error('External request timed out after 8 seconds'); throw error; }
  finally { clearTimeout(timer); }
}
async function requestAction(node, tenantId, data) {
  const { response, body } = await safeFetch(data.requestUrl, { method: data.requestMethod || 'POST', headers: { 'content-type': 'application/json', ...(data.requestHeaders || {}) }, body: ['GET','DELETE'].includes(data.requestMethod) ? undefined : JSON.stringify(data.requestBody ?? {}) });
  if (!response.ok) throw new Error(`External ${data.action} returned HTTP ${response.status}: ${body.slice(0, 300)}`);
  let parsed; try { parsed = body ? JSON.parse(body) : null; } catch { parsed = body.slice(0, 2000); }
  const undo = data.compensation === 'http' && data.compensationUrl ? { nodeId: node.id, action: 'http', compensationUrl: data.compensationUrl, compensationMethod: data.compensationMethod || 'POST', compensationBody: data.compensationBody ?? {}, requestResult: parsed } : null;
  return { message: `External ${data.action} succeeded (HTTP ${response.status})`, output: parsed, undo };
}

async function performTask(node, { tenantId, context }) {
  const data = node.data || {};
  if (data.action === 'condition') { const result = compareCondition(getContextPath(context, data.conditionPath), data.conditionOperator, data.conditionValue); return { message: `Condition evaluated ${result ? 'TRUE' : 'FALSE'}`, branch: result ? 'true' : 'false' }; }
  if (data.action === 'wait') await sleep(Math.min(Math.max(Number(data.delayMs) || 500, 0), 10_000));
  if (data.action === 'fail') throw new Error(data.message || 'Task configured to fail');
  if (data.action === 'transform') return { message: data.message || 'Demo transform complete' };
  if (data.action === 'script-transform') { const output = await runTransform(data.transformInput ?? {}, data.transformSteps ?? []); return { message: 'Declarative transformation completed', output }; }
  if (['http-request', 'webhook'].includes(data.action)) return requestAction(node, tenantId, data);
  if (['record-create', 'record-update', 'record-delete'].includes(data.action)) {
    const key = String(data.recordKey || '').trim(); if (!key || key.length > 120) throw new Error('Record actions require a key of 1–120 characters');
    const existing = await SagaRecord.findOne({ tenantId, key });
    if (data.action === 'record-create') { if (existing) throw new Error(`Record "${key}" already exists`); await SagaRecord.create({ tenantId, key, value: data.recordValue ?? null }); return { message: `Created record ${key}`, undo: { nodeId: node.id, action: 'record-create', recordKey: key, beforeExists: false } }; }
    if (data.action === 'record-update') { await SagaRecord.findOneAndUpdate({ tenantId, key }, { $set: { value: data.recordValue ?? null } }, { upsert: true, new: true, setDefaultsOnInsert: true }); return { message: `Updated record ${key}`, undo: { nodeId: node.id, action: 'record-update', recordKey: key, beforeExists: Boolean(existing), beforeValue: existing?.value ?? null } }; }
    if (!existing) throw new Error(`Cannot delete missing record "${key}"`); await SagaRecord.deleteOne({ tenantId, key }); return { message: `Deleted record ${key}`, undo: { nodeId: node.id, action: 'record-delete', recordKey: key, beforeExists: true, beforeValue: existing.value } };
  }
  return { message: data.message || `${data.label || 'Task'} completed` };
}

export async function applyCompensation(entry, tenantId) {
  if (entry.action === 'http') {
    const { response, body } = await safeFetch(entry.compensationUrl, { method: entry.compensationMethod || 'POST', headers: { 'content-type': 'application/json', 'x-flowsaga-compensation': 'true', 'idempotency-key': `${entry.runId}:${entry.nodeId}:compensate` }, body: JSON.stringify({ ...(entry.compensationBody || {}), originalResult: entry.requestResult }) });
    if (!response.ok) throw new Error(`External compensation returned HTTP ${response.status}: ${body.slice(0, 300)}`); return `External compensation completed (HTTP ${response.status})`;
  }
  const filter = { tenantId, key: entry.recordKey };
  if (entry.action === 'record-create') { await SagaRecord.deleteOne(filter); return `Removed record ${entry.recordKey}`; }
  if (entry.action === 'record-update') { if (entry.beforeExists) { await SagaRecord.findOneAndUpdate(filter, { $set: { value: entry.beforeValue } }, { upsert: true, new: true }); return `Restored previous value for ${entry.recordKey}`; } await SagaRecord.deleteOne(filter); return `Removed newly created record ${entry.recordKey}`; }
  if (entry.action === 'record-delete') { await SagaRecord.findOneAndUpdate(filter, { $set: { value: entry.beforeValue } }, { upsert: true, new: true }); return `Restored deleted record ${entry.recordKey}`; }
  throw new Error(`No compensation handler for ${entry.action}`);
}

export async function executeWorkflow({ workflow, tenantId, trigger = null }) {
  const validation = validateGraph(workflow.nodes, workflow.edges); if (!validation.valid) throw new Error(validation.errors.join(' '));
  const run = await Run.create({ tenantId, workflowId: workflow._id, workflowName: workflow.name, status: 'running', startedAt: new Date(), sagaJournal: [], trigger: trigger ? { eventId: trigger.eventId, type: trigger.type } : undefined });
  const outgoing = new Map(workflow.nodes.map(n => [n.id, []])); const incoming = new Map(workflow.nodes.map(n => [n.id, []]));
  for (const edge of workflow.edges) { outgoing.get(edge.source)?.push(edge); incoming.get(edge.target)?.push(edge); }
  const order = topologicalOrder(workflow.nodes, workflow.edges);
  const activeEdges = new Set(); const completed = []; const context = { trigger: trigger || {}, input: trigger?.payload || {} };
  const log = async (nodeId, level, message) => { const entry = { at: new Date(), nodeId, level, message }; run.logs.push(entry); await run.save(); emit(tenantId, 'run:log', { runId: String(run._id), ...entry }); };
  emit(tenantId, 'run:started', { runId: String(run._id), workflowName: workflow.name });
  try {
    for (const node of order) {
      const id = node.id;
      const parents = incoming.get(id) || [];
      if (parents.length && !parents.some(edge => activeEdges.has(edge.id || `${edge.source}->${edge.target}`))) { emit(tenantId, 'node:status', { runId: String(run._id), nodeId: id, status: 'skipped' }); continue; }
      const retries = Math.min(Math.max(Number(node.data?.retries ?? 2), 0), 5); let attempt = 0; let result;
      emit(tenantId, 'node:status', { runId: String(run._id), nodeId: node.id, status: 'running' });
      while (attempt <= retries) {
        try { attempt++; await log(node.id, 'info', `Attempt ${attempt}/${retries + 1}: ${node.data?.label || node.id}`); result = await performTask(node, { tenantId, context }); break; }
        catch (error) {
          await log(node.id, 'error', error.message);
          if (attempt > retries) { await DeadLetter.create({ tenantId, runId: String(run._id), workflowId: String(workflow._id), nodeId: node.id, taskLabel: node.data?.label || node.id, error: error.message, attempts: attempt, status: 'open' }); throw error; }
          const strategy = ['exponential','linear','fixed'].includes(node.data?.retryStrategy) ? node.data.retryStrategy : 'exponential'; const base = Math.min(Math.max(Number(node.data?.retryDelayMs) || 500, 100), 30000); const max = Math.min(Math.max(Number(node.data?.maxRetryDelayMs) || 8000, base), 60000); const delay = Math.min(strategy === 'fixed' ? base : strategy === 'linear' ? base * attempt : base * (2 ** (attempt - 1)), max); await log(node.id, 'warning', `Retrying in ${delay} ms (${strategy} backoff)`); await sleep(delay);
        }
      }
      completed.push(node); if (result?.undo) { run.sagaJournal.push({ ...result.undo, runId: String(run._id) }); await run.save(); }
      if (result?.output !== undefined) context[node.id] = result.output;
      run.completedNodeIds.push(node.id); await run.save(); await log(node.id, 'success', result?.message || 'Task succeeded'); emit(tenantId, 'node:status', { runId: String(run._id), nodeId: node.id, status: 'completed', output: result?.output });
      let next = outgoing.get(id) || [];
      if (node.data?.action === 'condition') next = next.filter(e => { const label = String(e.sourceHandle || e.label || '').toLowerCase(); return result.branch === 'true' ? ['true','yes','pass','1'].includes(label) : ['false','no','fail','0'].includes(label); });
      for (const edge of next) activeEdges.add(edge.id || `${edge.source}->${edge.target}`);
    }
    run.status = 'completed'; run.finishedAt = new Date(); run.durationMs = run.finishedAt - run.startedAt; await run.save(); emit(tenantId, 'run:finished', { runId: String(run._id), status: run.status }); return run;
  } catch (error) {
    run.status = 'failed'; run.error = error.message; await run.save(); await log('saga', 'warning', `Workflow failed: ${error.message}. Starting compensation in reverse order.`);
    let attempted = 0, succeeded = 0;
    for (const entry of [...run.sagaJournal].reverse()) { const node = completed.find(item => item.id === entry.nodeId); if (node?.data?.compensation === 'none') continue; attempted++; try { const message = await applyCompensation(entry, tenantId); entry.compensated = true; await log(entry.nodeId, 'compensation', message); emit(tenantId, 'node:status', { runId: String(run._id), nodeId: entry.nodeId, status: 'compensated' }); succeeded++; } catch (compError) { entry.compensationError = compError.message; await log(entry.nodeId, 'error', `Compensation failed: ${compError.message}`); emit(tenantId, 'node:status', { runId: String(run._id), nodeId: entry.nodeId, status: 'compensation-failed' }); } await run.save(); }
    if (attempted > 0 && succeeded === attempted) run.status = 'compensated'; else if (attempted > 0 && succeeded > 0) run.status = 'compensation-partial'; run.finishedAt = new Date(); run.durationMs = run.finishedAt - run.startedAt; await run.save(); emit(tenantId, 'run:finished', { runId: String(run._id), status: run.status, error: error.message }); return run;
  }
}
