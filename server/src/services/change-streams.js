import mongoose from 'mongoose';
import { TriggerEvent, Workflow } from '../models.js';
import { executeWorkflow } from './runner.js';

let stream;
let active = false;

export async function processTriggerEvent(eventId) {
  const event = await TriggerEvent.findById(eventId);
  if (!event || event.status !== 'received') return { skipped: true };

  event.status = 'processing';
  await event.save();

  try {
    const workflows = await Workflow.find({
      tenantId: event.tenantId,
      'trigger.enabled': true,
      'trigger.eventType': event.type
    }).limit(25);

    event.matchedWorkflowIds = workflows.map((workflow) => workflow._id);
    for (const workflow of workflows) {
      // Each event is processed once by this consumer; the event collection is watched
      // for inserts only, so status updates cannot recursively trigger another run.
      await executeWorkflow({ workflow, tenantId: event.tenantId, trigger: { eventId: String(event._id), type: event.type, payload: event.payload } });
    }
    event.status = 'processed';
    event.processedAt = new Date();
    await event.save();
    return { matched: workflows.length };
  } catch (error) {
    event.status = 'failed';
    event.error = error.message;
    event.processedAt = new Date();
    await event.save();
    throw error;
  }
}

export function startChangeStreamConsumer() {
  if (active) return;
  active = true;
  if (mongoose.connection.readyState !== 1) {
    console.warn('[change-streams] MongoDB is not connected; consumer not started.');
    active = false;
    return;
  }
  try {
    stream = TriggerEvent.watch([{ $match: { operationType: 'insert' } }], { fullDocument: 'updateLookup' });
    stream.on('change', async (change) => {
      try { await processTriggerEvent(change.fullDocument._id); }
      catch (error) { console.error('[change-streams] Event processing failed:', error.message); }
    });
    stream.on('error', (error) => {
      console.error('[change-streams] Stream error. MongoDB replica-set support is required:', error.message);
    });
    console.log('[change-streams] Listening for new trigger events.');
  } catch (error) {
    active = false;
    console.error('[change-streams] Could not start. Use MongoDB replica set or Atlas:', error.message);
  }
}

export async function stopChangeStreamConsumer() {
  active = false;
  if (stream) await stream.close();
  stream = undefined;
}
