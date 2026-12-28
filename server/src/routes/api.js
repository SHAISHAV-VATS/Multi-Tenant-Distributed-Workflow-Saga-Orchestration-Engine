import { Router } from 'express';
import mongoose from 'mongoose';
import crypto from 'node:crypto';
import { ApiKey } from '../models.js';
import { Workflow, Run, DeadLetter, TriggerEvent } from '../models.js';
import { validateGraph } from '../services/graph.js';
import { executeWorkflow } from '../services/runner.js';
const router = Router();

// Tenant API keys: plaintext is returned only at creation/rotation time.
router.get('/api-keys', async (req, res, next) => { try { const rows = await ApiKey.find({ tenantId: req.tenantId }).sort({ createdAt: -1 }).select('-keyHash'); res.json(rows); } catch (e) { next(e); } });
router.post('/api-keys', async (req, res, next) => { try {
  const name = String(req.body?.name || '').trim(); if (!name || name.length > 80) return res.status(400).json({ message: 'Key name is required (max 80 characters)' });
  if (await ApiKey.countDocuments({ tenantId: req.tenantId, revokedAt: null }) >= 20) return res.status(429).json({ message: 'A tenant can have at most 20 active API keys.' });
  const secret = `fs_${crypto.randomBytes(32).toString('base64url')}`;
  const row = await ApiKey.create({ tenantId: req.tenantId, name, keyHash: crypto.createHash('sha256').update(secret).digest('hex'), prefix: secret.slice(0, 11), createdBy: req.userId || 'api' });
  res.status(201).json({ id: row._id, name: row.name, prefix: row.prefix, key: secret, warning: 'Copy this key now. It cannot be retrieved again.' });
} catch (e) { next(e); } });
router.post('/api-keys/:id/rotate', async (req, res, next) => { try {
  const row = await ApiKey.findOne({ _id: req.params.id, tenantId: req.tenantId, revokedAt: null }); if (!row) return res.status(404).json({ message: 'Active API key not found' });
  const secret = `fs_${crypto.randomBytes(32).toString('base64url')}`; row.keyHash = crypto.createHash('sha256').update(secret).digest('hex'); row.prefix = secret.slice(0, 11); row.lastUsedAt = null; await row.save();
  res.json({ id: row._id, name: row.name, prefix: row.prefix, key: secret, warning: 'Previous key is invalid. Copy this key now; it cannot be retrieved again.' });
} catch (e) { next(e); } });
router.delete('/api-keys/:id', async (req, res, next) => { try { const row = await ApiKey.findOneAndUpdate({ _id: req.params.id, tenantId: req.tenantId, revokedAt: null }, { $set: { revokedAt: new Date() } }, { new: true }).select('-keyHash'); if (!row) return res.status(404).json({ message: 'Active API key not found' }); res.json({ success: true, key: row }); } catch (e) { next(e); } });


router.get('/workflows', async (req, res, next) => { try { res.json(await Workflow.find({ tenantId: req.tenantId }).sort({ updatedAt: -1 })); } catch (e) { next(e); } });
router.post('/workflows', async (req, res, next) => {
  try {
    const { name, description = '', nodes = [], edges = [], trigger = {} } = req.body;
    if (!name?.trim()) return res.status(400).json({ message: 'Workflow name is required' });
    const workflowLimit = Number(process.env.TENANT_WORKFLOW_QUOTA || 100);
    if (await Workflow.countDocuments({ tenantId: req.tenantId }) >= workflowLimit) return res.status(429).json({ message: `Workflow quota reached (${workflowLimit}).` });
    const graph = validateGraph(nodes, edges);
    if (!graph.valid) return res.status(400).json({ message: 'Invalid DAG', errors: graph.errors });
    const workflow = await Workflow.create({ tenantId: req.tenantId, name: name.trim(), description, nodes, edges, trigger });
    res.status(201).json(workflow);
  } catch (e) { next(e); }
}); 
router.get('/workflows/:id', async (req, res, next) => { try { const item = await Workflow.findOne({ _id: req.params.id, tenantId: req.tenantId }); if (!item) return res.status(404).json({ message: 'Workflow not found' }); res.json(item); } catch (e) { next(e); } });
router.put('/workflows/:id', async (req, res, next) => {
  try {
    const { name, description = '', nodes = [], edges = [], trigger = {} } = req.body;
    const graph = validateGraph(nodes, edges);
    if (!graph.valid) return res.status(400).json({ message: 'Invalid DAG', errors: graph.errors });
    const item = await Workflow.findOneAndUpdate({ _id: req.params.id, tenantId: req.tenantId }, { name, description, nodes, edges, trigger }, { new: true, runValidators: true });
    if (!item) return res.status(404).json({ message: 'Workflow not found' }); res.json(item);
  } catch (e) { next(e); }
});
router.delete('/workflows/:id', async (req, res, next) => { try { const item = await Workflow.findOneAndDelete({ _id: req.params.id, tenantId: req.tenantId }); if (!item) return res.status(404).json({ message: 'Workflow not found' }); res.json({ success: true }); } catch (e) { next(e); } });
router.post('/workflows/:id/run', async (req, res, next) => {
  try {
    const workflow = await Workflow.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!workflow) return res.status(404).json({ message: 'Workflow not found' });
    const dailyLimit = Number(process.env.TENANT_DAILY_RUN_QUOTA || 1000);
    const since = new Date(Date.now() - 86400000);
    const todayRuns = await Run.countDocuments({ tenantId: req.tenantId, createdAt: { $gte: since } });
    if (todayRuns >= dailyLimit) return res.status(429).json({ message: `Daily run quota reached (${dailyLimit}).` });
    const payload = req.body?.payload && typeof req.body.payload === 'object' ? req.body.payload : undefined;
    const run = await executeWorkflow({ workflow, tenantId: req.tenantId, trigger: payload ? { eventId: `manual:${Date.now()}`, type: 'manual', payload } : null }); res.status(202).json(run);
  } catch (e) { next(e); }
});

router.post('/events', async (req, res, next) => {
  try {
    const type = String(req.body?.type || '').trim();
    if (!type || type.length > 120) return res.status(400).json({ message: 'Event type is required (max 120 characters)' });
    const event = await TriggerEvent.create({
      tenantId: req.tenantId,
      type,
      payload: req.body?.payload ?? {},
      status: 'received'
    });
    res.status(202).json({ accepted: true, eventId: String(event._id), status: event.status });
  } catch (e) { next(e); }
});
router.get('/events', async (req, res, next) => {
  try { res.json(await TriggerEvent.find({ tenantId: req.tenantId }).sort({ createdAt: -1 }).limit(50)); }
  catch (e) { next(e); }
});
router.get('/runs', async (req, res, next) => { try { res.json(await Run.find({ tenantId: req.tenantId }).sort({ createdAt: -1 }).limit(30)); } catch (e) { next(e); } });
router.get('/runs/:id', async (req, res, next) => { try { const run = await Run.findOne({ _id: req.params.id, tenantId: req.tenantId }); if (!run) return res.status(404).json({ message: 'Run not found' }); res.json(run); } catch (e) { next(e); } });
router.get('/dlq', async (req, res, next) => { try { res.json(await DeadLetter.find({ tenantId: req.tenantId }).sort({ createdAt: -1 }).limit(100)); } catch (e) { next(e); } });
router.post('/dlq/:id/replay', async (req, res, next) => {
  try {
    const item = await DeadLetter.findOne({ _id: req.params.id, tenantId: req.tenantId });
    if (!item) return res.status(404).json({ message: 'Dead-letter item not found' });
    if (item.status === 'replayed') return res.status(409).json({ message: 'This item has already been replayed', replayRunId: item.replayRunId });
    const workflow = await Workflow.findOne({ _id: item.workflowId, tenantId: req.tenantId });
    if (!workflow) return res.status(404).json({ message: 'Original workflow no longer exists' });
    const dailyLimit = Number(process.env.TENANT_DAILY_RUN_QUOTA || 1000);
    const todayRuns = await Run.countDocuments({ tenantId: req.tenantId, createdAt: { $gte: new Date(Date.now() - 86400000) } });
    if (todayRuns >= dailyLimit) return res.status(429).json({ message: `Daily run quota reached (${dailyLimit}).` });
    const replay = await executeWorkflow({ workflow, tenantId: req.tenantId, trigger: { eventId: `dlq-replay:${item._id}`, type: 'dlq-replay' } });
    item.status = 'replayed'; item.replayedAt = new Date(); item.replayRunId = String(replay._id); item.lastReplayError = replay.error || '';
    await item.save();
    res.status(202).json({ message: 'Workflow replay submitted from the beginning', deadLetterId: String(item._id), runId: String(replay._id), status: replay.status });
  } catch (e) { next(e); }
});
router.patch('/dlq/:id/resolve', async (req, res, next) => {
  try { const item = await DeadLetter.findOneAndUpdate({ _id: req.params.id, tenantId: req.tenantId, status: 'open' }, { $set: { status: 'resolved' } }, { new: true }); if (!item) return res.status(404).json({ message: 'Open dead-letter item not found' }); res.json(item); }
  catch (e) { next(e); }
});
router.get('/dashboard', async (req, res, next) => {
  try {
    const tenantId = req.tenantId;
    const [workflowCount, dlqCount, runs, runCounts, duration, failures] = await Promise.all([
      Workflow.countDocuments({ tenantId }),
      DeadLetter.countDocuments({ tenantId }),
      Run.find({ tenantId }).sort({ createdAt: -1 }).limit(10).select('workflowName status createdAt finishedAt startedAt durationMs error'),
      Run.aggregate([{ $match: { tenantId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]),
      Run.aggregate([{ $match: { tenantId, durationMs: { $gte: 0 } } }, { $group: { _id: null, avg: { $avg: '$durationMs' }, max: { $max: '$durationMs' }, count: { $sum: 1 } } }]),
      Run.aggregate([{ $match: { tenantId, status: { $in: ['failed', 'compensated', 'compensation-partial'] }, createdAt: { $gte: new Date(Date.now() - 7 * 86400000) } } }, { $group: { _id: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } }, count: { $sum: 1 } } }, { $sort: { _id: 1 } }])
    ]);
    const totalRuns = runCounts.reduce((sum, item) => sum + item.count, 0);
    const quota = { workflows: Number(process.env.TENANT_WORKFLOW_QUOTA || 100), runsPerDay: Number(process.env.TENANT_DAILY_RUN_QUOTA || 1000), requestsPerMinute: 120 };
    res.json({ workflowCount, dlqCount, runs, runCounts: Object.fromEntries(runCounts.map((x) => [x._id, x.count])),
      metrics: { totalRuns, averageDurationMs: Math.round(duration[0]?.avg || 0), maxDurationMs: duration[0]?.max || 0, measuredRuns: duration[0]?.count || 0,
        failureRate: totalRuns ? Number((((runCounts.find((x) => x._id === 'failed')?.count || 0) / totalRuns) * 100).toFixed(1)) : 0 },
      failureHeatmap: failures, quotas: { ...quota, workflowUsage: workflowCount } });
  } catch (e) { next(e); }
});
export default router;
