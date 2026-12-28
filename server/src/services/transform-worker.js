import { parentPort, workerData } from 'node:worker_threads';

function pathGet(object, path) { return path.split('.').reduce((v, key) => v == null ? undefined : v[key], object); }
function pathSet(object, path, value) {
  const parts = path.split('.'); let cursor = object;
  for (const part of parts.slice(0, -1)) { if (!cursor[part] || typeof cursor[part] !== 'object') cursor[part] = {}; cursor = cursor[part]; }
  cursor[parts.at(-1)] = value;
}
function run(input, steps) {
  let value = structuredClone(input);
  for (const step of steps) {
    const path = String(step.path || '');
    if (path.length > 160 || (path && !/^[\w.-]+$/.test(path)) || path.split('.').some(k => ['__proto__','prototype','constructor'].includes(k))) throw new Error('Invalid transformation path');
    const current = path ? pathGet(value, path) : value;
    let next;
    switch (step.op) {
      case 'set': next = step.value; break;
      case 'uppercase': next = String(current ?? '').toUpperCase(); break;
      case 'lowercase': next = String(current ?? '').toLowerCase(); break;
      case 'trim': next = String(current ?? '').trim(); break;
      case 'toNumber': next = Number(current); if (!Number.isFinite(next)) throw new Error('toNumber produced a non-finite value'); break;
      case 'add': next = Number(current) + Number(step.value); break;
      case 'multiply': next = Number(current) * Number(step.value); break;
      case 'append': next = String(current ?? '') + String(step.value ?? ''); break;
      case 'prepend': next = String(step.value ?? '') + String(current ?? ''); break;
      case 'pick': next = Object.fromEntries((step.keys || []).filter((k) => Object.hasOwn(value, k)).map((k) => [k, value[k]])); value = next; continue;
      case 'omit': for (const key of step.keys || []) delete value[key]; continue;
      default: throw new Error(`Unsupported operation: ${step.op}`);
    }
    if (path) pathSet(value, path, next); else value = next;
  }
  return value;
}
try { parentPort.postMessage({ ok: true, value: run(workerData.input, workerData.steps) }); }
catch (error) { parentPort.postMessage({ ok: false, error: error.message }); }
