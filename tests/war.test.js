// Whole battles, each in its own process so they run side by side
import test from 'node:test'; import { execFile } from 'node:child_process'; import { promisify } from 'node:util'; import { fileURLToPath } from 'node:url';
const run = promisify(execFile), f = fileURLToPath(new URL('./war.mjs', import.meta.url));
for (const [m, s, p] of [['castle', 1, 20], ['village', 2, 20], ['pass', 3, 20], ['castle', 4, 50]]) test(`AI battle on ${m}, ${p} a side`, { concurrency: true }, async t => { const r = await run(process.execPath, [f, m, s, p]); t.diagnostic(r.stdout.trim()); });
