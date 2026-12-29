import mongoose from 'mongoose';

const nodeSchema = new mongoose.Schema({
  id: { type: String, required: true },
  type: { type: String, default: 'task' },
  position: { x: Number, y: Number },
  data: {
    label: { type: String, default: 'Task' },
    action: { type: String, enum: ['log', 'wait', 'transform', 'fail', 'record-create', 'record-update', 'record-delete', 'script-transform', 'condition', 'http-request', 'webhook'], default: 'log' },
    recordKey: { type: String, default: '' },
    recordValue: { type: mongoose.Schema.Types.Mixed, default: null },
    message: { type: String, default: 'Task completed' },
    transformInput: { type: mongoose.Schema.Types.Mixed, default: {} },
    transformSteps: { type: [mongoose.Schema.Types.Mixed], default: [] },
    delayMs: { type: Number, default: 500 },
    retries: { type: Number, default: 2 },
    retryStrategy: { type: String, enum: ['exponential', 'linear', 'fixed'], default: 'exponential' },
    retryDelayMs: { type: Number, default: 500, min: 100, max: 30000 },
    maxRetryDelayMs: { type: Number, default: 8000, min: 100, max: 60000 },
    compensation: { type: String, enum: ['log', 'none', 'http'], default: 'log' },
    conditionPath: { type: String, default: '' },
    conditionOperator: { type: String, enum: ['equals','not-equals','greater-than','less-than','contains','exists','truthy'], default: 'truthy' },
    conditionValue: { type: mongoose.Schema.Types.Mixed, default: null },
    requestUrl: { type: String, default: '' },
    requestMethod: { type: String, enum: ['GET','POST','PUT','PATCH','DELETE'], default: 'POST' },
    requestHeaders: { type: mongoose.Schema.Types.Mixed, default: {} },
    requestBody: { type: mongoose.Schema.Types.Mixed, default: {} },
    compensationUrl: { type: String, default: '' },
    compensationMethod: { type: String, enum: ['POST','PUT','PATCH','DELETE'], default: 'POST' },
    compensationBody: { type: mongoose.Schema.Types.Mixed, default: {} }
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
  trigger: { enabled: { type: Boolean, default: false }, eventType: { type: String, default: '' } },
  nodes: [nodeSchema], edges: [edgeSchema]
}, { timestamps: true });
workflowSchema.index({ tenantId: 1, updatedAt: -1 });

const runSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  workflowId: { type: mongoose.Schema.Types.ObjectId, ref: 'Workflow', required: true },
  workflowName: String,
  status: { type: String, enum: ['pending', 'running', 'completed', 'failed', 'compensated', 'compensation-partial'], default: 'pending' },
  startedAt: Date, finishedAt: Date, durationMs: Number, trigger: { eventId: String, type: { type: String }, payload: mongoose.Schema.Types.Mixed }, logs: [{ at: Date, nodeId: String, level: String, message: String }],
  completedNodeIds: [String],
  sagaJournal: [{ nodeId: String, runId: String, action: String, recordKey: String, beforeExists: Boolean, beforeValue: mongoose.Schema.Types.Mixed, afterValue: mongoose.Schema.Types.Mixed, compensationUrl: String, compensationMethod: String, compensationBody: mongoose.Schema.Types.Mixed, requestResult: mongoose.Schema.Types.Mixed, compensated: { type: Boolean, default: false }, compensationError: String }],
  error: String
}, { timestamps: true });
runSchema.index({ tenantId: 1, createdAt: -1 });

const dlqSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true }, runId: String,
  workflowId: String, nodeId: String, taskLabel: String, error: String, attempts: Number,
  status: { type: String, enum: ['open', 'replayed', 'resolved'], default: 'open' },
  replayedAt: Date, replayRunId: String, lastReplayError: String,
  createdAt: { type: Date, default: Date.now }
});
dlqSchema.index({ tenantId: 1, createdAt: -1 });

export const Workflow = mongoose.model('Workflow', workflowSchema);
export const Run = mongoose.model('Run', runSchema);
export const DeadLetter = mongoose.model('DeadLetter', dlqSchema);

const sagaRecordSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  key: { type: String, required: true },
  value: { type: mongoose.Schema.Types.Mixed, default: null }
}, { timestamps: true });
sagaRecordSchema.index({ tenantId: 1, key: 1 }, { unique: true });
export const SagaRecord = mongoose.model('SagaRecord', sagaRecordSchema);

const triggerEventSchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  type: { type: String, required: true, maxlength: 120 },
  payload: { type: mongoose.Schema.Types.Mixed, default: {} },
  status: { type: String, enum: ['received', 'processing', 'processed', 'failed', 'ignored'], default: 'received' },
  matchedWorkflowIds: [{ type: mongoose.Schema.Types.ObjectId }],
  error: String,
  receivedAt: { type: Date, default: Date.now },
  processedAt: Date
}, { timestamps: true });
triggerEventSchema.index({ tenantId: 1, createdAt: -1 });
export const TriggerEvent = mongoose.model('TriggerEvent', triggerEventSchema);


const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, maxlength: 80 },
  email: { type: String, required: true, trim: true, lowercase: true, unique: true, index: true },
  passwordHash: { type: String, required: true, select: false },
  tenantId: { type: String, required: true, unique: true, index: true },
  role: { type: String, enum: ['owner', 'member'], default: 'owner' }
}, { timestamps: true });
export const User = mongoose.model('User', userSchema);

const apiKeySchema = new mongoose.Schema({
  tenantId: { type: String, required: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 80 },
  keyHash: { type: String, required: true, unique: true, index: true },
  prefix: { type: String, required: true },
  createdBy: String,
  lastUsedAt: Date,
  revokedAt: Date
}, { timestamps: true });
apiKeySchema.index({ tenantId: 1, revokedAt: 1 });
export const ApiKey = mongoose.model('ApiKey', apiKeySchema);
