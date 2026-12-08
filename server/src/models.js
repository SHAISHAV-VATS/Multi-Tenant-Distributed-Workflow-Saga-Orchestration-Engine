import mongoose from 'mongoose';

const nodeSchema = new mongoose.Schema({
  id: { type: String, required: true },
  type: { type: String, default: 'task' },
  position: { x: Number, y: Number },
  data: {
    label: { type: String, default: 'Task' },
    action: { type: String, enum: ['log', 'wait', 'transform', 'fail'], default: 'log' },
    message: { type: String, default: 'Task completed' },
    delayMs: { type: Number, default: 500 },
    retries: { type: Number, default: 2 },
    compensation: { type: String, enum: ['log', 'none'], default: 'log' }
  }
}, { _id: false });
const edgeSchema = new mongoose.Schema({
  id: String, source: { type: String, required: true }, target: { type: String, required: true },
  sourceHandle: String, targetHandle: String, label: String
}, { _id: false });

const workflowSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  name: { type: String, required: true },
  description: { type: String, default: '' },
  nodes: [nodeSchema], edges: [edgeSchema]
}, { timestamps: true });
workflowSchema.index({ tenantId: 1, updatedAt: -1 });

const runSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  workflowId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workflow', required: true },
  workflowName: String,
  status: { type: String, enum: ['pending', 'running', 'completed', 'failed', 'compensated'], default: 'pending' },
  startedAt: Date, finishedAt: Date, logs: [{ at: Date, nodeId: String, level: String, message: String }],
  completedNodeIds: [String], error: String
}, { timestamps: true });
runSchema.index({ tenantId: 1, createdAt: -1 });

const dlqSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true }, runId: String,
  workflowId: String, nodeId: String, taskLabel: String, error: String, attempts: Number,
  createdAt: { type: Date, default: Date.now }
});
dlqSchema.index({ tenantId: 1, createdAt: -1 });

export const Workflow = mongoose.model('Workflow', workflowSchema);
export const Run = mongoose.model('Run', runSchema);
export const DeadLetter = mongoose.model('DeadLetter', dlqSchema);
