// Паритет JS ↔ Python: assets/js/callguard.js (v3) против эталонов scripts/export_model.py (tests/fixtures/callguard-v3-ref.json).
// node tests/js/callguard-parity.mjs
import fs from 'node:fs';
import vm from 'node:vm';
const root = new URL('../../', import.meta.url);
const read = (p) => fs.readFileSync(new URL(p, root), 'utf8');
const ctx = { atob, Math, Map, Set, Float32Array, Object, Array, String, RegExp, JSON };
ctx.window = ctx;
vm.createContext(ctx);
for (const f of ['assets/data/callguard-model.js', 'assets/data/callguard-v3.js', 'assets/js/callguard.js']) vm.runInContext(read(f), ctx, { filename: f });
const ref = JSON.parse(read('tests/fixtures/callguard-v3-ref.json'));
const CG = ctx.NX.CallGuard;
let worst = 0, fails = 0;
for (const c of ref.cases) {
  const got = CG.scanLines(c.lines).map((r) => r.p);
  c.p.forEach((p, k) => { const d = Math.abs(p - got[k]); worst = Math.max(worst, d); if (d > 1e-4) fails++; });
}
console.log(`callguard v${CG.version}: ${ref.cases.length} звонков, макс. расхождение с Python ${worst.toExponential(2)}`);
if (CG.version !== 3 || fails) { console.error('FAIL', fails); process.exit(1); }
console.log('passed');
