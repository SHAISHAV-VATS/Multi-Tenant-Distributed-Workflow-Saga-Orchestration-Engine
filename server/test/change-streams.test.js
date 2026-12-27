import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
const source = await readFile(new URL('../src/services/change-streams.js', import.meta.url), 'utf8');
test('change stream watches inserts only to avoid recursive status updates', () => assert.match(source, /operationType:\s*'insert'/));
test('trigger matching is tenant-scoped and event-type scoped', () => {
  assert.match(source, /tenantId:\s*event\.tenantId/);
  assert.match(source, /'trigger\.eventType':\s*event\.type/);
});
test('event processor limits fan-out per event', () => assert.match(source, /\.limit\(25\)/));
