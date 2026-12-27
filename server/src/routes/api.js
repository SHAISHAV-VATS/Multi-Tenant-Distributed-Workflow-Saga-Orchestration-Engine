import { Router } from 'express';
import mongoose from 'mongoose';
import { Workflow, Run, DeadLetter, TriggerEvent } from '../models.js';
import { validateGraph } from '../services/graph.js';
import { executeWorkflow } from '../services/runner.js';
const router = Router();

router.get('/workflows', async (req, res, next) => { try { res.json(await Workflow.find({ tenantId: req.tenantId }).sort({ updatedAt: -1 })); } catch (e) { next(e); } });
router.post('/workflows', async (req, res, next) => {
  try {
    const { name, description = '', nodes = [], edges = [], trigger = {} } = req.body;
    if (!name?.trim()) return res.status(400).json({ message: 'Workflow name is required' });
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
    const run = await executeWorkflow({ workflow, tenantId: req.tenantId }); res.status(202).json(run);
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
router.get('/dashboard', async (req, res, next) => {
  try {
    const [workflowCount, runs, dlqCount] = await Promise.all([
      Workflow.countDocuments({ tenantId: req.tenantId }),
      Run.find({ tenantId: req.tenantId }).sort({ createdAt: -1 }).limit(10).select('workflowName status createdAt finishedAt error'),
      DeadLetter.countDocuments({ tenantId: req.tenantId })
    ]);
    const runCounts = await Run.aggregate([{ $match: { tenantId: req.tenantId } }, { $group: { _id: '$status', count: { $sum: 1 } } }]);
    res.json({ workflowCount, dlqCount, runs, runCounts: Object.fromEntries(runCounts.map((x) => [x._id, x.count])) });
  } catch (e) { next(e); }
});
export default router;
