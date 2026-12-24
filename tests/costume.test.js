import test from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
const src = readFileSync(new URL('../js/knight.js', import.meta.url), 'utf8'), list = src.slice(src.indexOf('COSTUMES = ['), src.indexOf('];', src.indexOf('COSTUMES = ['))), ids = [...list.matchAll(/id: '(\w+)'/g)].map(m => m[1]);
test('every costume has its own name, a helmet and a menu picture', () => {
  assert.equal(ids.length, 5); assert.equal(new Set(ids).size, 5); assert.equal([...list.matchAll(/helm: [0-3]\b/g)].length, 5);
  for (const id of ids) assert(existsSync(new URL(`../assets/costumes/${id}.webp`, import.meta.url)), id);
});
