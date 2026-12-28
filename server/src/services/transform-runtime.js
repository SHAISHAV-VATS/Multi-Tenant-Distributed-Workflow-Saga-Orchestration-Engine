import { Worker } from 'node:worker_threads';
import { fileURLToPath } from 'node:url';
const workerFile = fileURLToPath(new URL('./transform-worker.js', import.meta.url));
const MAX_BYTES = 256 * 1024;
export function validateTransform(input, steps) {
  if (!Array.isArray(steps) || steps.length > 50) throw new Error('Transform requires at most 50 declarative steps');
  const bytes = Buffer.byteLength(JSON.stringify(input ?? null));
  if (bytes > MAX_BYTES) throw new Error('Transform input exceeds 256 KB');
  const allowed = new Set(['set','uppercase','lowercase','trim','toNumber','add','multiply','append','prepend','pick','omit']);
  for (const step of steps) {
    if (!step || !allowed.has(step.op)) throw new Error(`Unsupported transform operation: ${step?.op}`);
    if (['pick','omit'].includes(step.op) && (!Array.isArray(step.keys) || step.keys.length > 100 || step.keys.some((k) => typeof k !== 'string'))) throw new Error(`${step.op} requires a list of up to 100 keys`);
  }
}
export function runTransform(input, steps, timeoutMs = 1500) {
  validateTransform(input, steps);
  return new Promise((resolve, reject) => {
    const worker = new Worker(workerFile, { workerData: { input, steps }, resourceLimits: { maxOldGenerationSizeMb: 32, maxYoungGenerationSizeMb: 8, stackSizeMb: 2 } });
    let settled = false;
    const finish = (fn, value) => { if (settled) return; settled = true; clearTimeout(timer); fn(value); };
    const timer = setTimeout(() => { worker.terminate(); finish(reject, new Error('Transformation timed out')); }, Math.min(Math.max(timeoutMs, 100), 5000));
    worker.once('message', (message) => message.ok ? finish(resolve, message.value) : finish(reject, new Error(message.error)));
    worker.once('error', (error) => finish(reject, error));
    worker.once('exit', (code) => { if (code && !settled) finish(reject, new Error(`Transform worker exited with code ${code}`)); });
  });
}
