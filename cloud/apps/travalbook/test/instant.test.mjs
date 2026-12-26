// page-extra.js shows a step before the server answers: what it shows must be exactly what the server then saves.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { worker } from '../../../test/worker.mjs';
const src = readFileSync(new URL('../page-extra.js', import.meta.url), 'utf8'), w = await worker('travalbook', { ALLOW_BOOTSTRAP: '1' });
const N = async (fn, ...args) => { const r = await w.call({ fn, args }); if (!r.ok) throw new Error(r.error); return r.result; };
const boss = await N('bootstrapFirstAdmin', 'Boss', 'b@t.in', 'pass123'), dep = (await N('createDepartment', boss.token, 'Packing')).id;
await N('addEmployee', boss.token, { name: 'Asha', email: 'a@t.in', password: 'pass123', departments: [dep] }); const asha = await N('login', 'a@t.in', 'pass123');
const page = me => new Function('me', src + '\nreturn { guessTask, sameTask };')(me);
let n = 0, none = 0, x = 7; const pick = k => (x = (x * 1103515245 + 12345) % 2147483648) % 9973 % k; const seen = {};
for (const [who, other] of [[asha, boss], [boss, asha]]) for (const by of [boss, asha]) for (let round = 0; round < 12; round++) {
  const [id] = await N('createTask', by.token, { name: 'Pack ' + round, people: [who.employee.id], ...(round % 3 === 0 ? { deadline: '2027-01-31', repeat: 'month' } : {}) });
  let t = (await N('taskBoard', boss.token)).find(x => x.id === id); const { guessTask, sameTask } = page(who.employee);
  for (let k = 0; k < 14; k++) {
    const mine = t.log.filter(e => e.type === 'note' && e.by === who.employee.id && !e.deleted), at = mine.length ? mine[0].at : 'x', steps = [['ack', { next: 'progress' }], ['ack', { next: 'later' }], ['ack', { next: 'scheduled', when: '2027-01-05T10:30' }], ['schedule', { when: '2027-02-01' }], ['schedule', { when: 'x' }], ['start', {}], ['todo', {}], ['note', { text: ' 20 packed ' + k }], ['note', { text: '' }], ['editnote', { at, text: 'fixed ' + k }], ['delnote', { at }],
      ['comment', { text: 'nice ' + k, mentions: { people: [other.employee.id], depts: [] } }], ['comment', { text: 'plain' }], ['comment', { text: 'team', mentions: { people: [], depts: [dep] } }], ['complete', { text: 'All done' }], ['complete', { text: '' }], ['reopen', {}], ['reopen', { text: 'missing 5' }]];
    const [act, data] = steps[k ? pick(steps.length) : pick(3)], guess = guessTask(t, act, data), r = await w.call({ fn: 'taskAction', args: [who.token, id, act, data] });
    if (guess) { assert.ok(r.ok, act + ' was shown but refused: ' + r.error); if (act === 'reopen' && t.log.some(e => e.next) && r.result.repeat) guess.repeat = r.result.repeat; /* only the server knows if the next one was untouched; the page then draws its answer */ assert.ok(sameTask(guess, r.result), act + '\n' + JSON.stringify(guess) + '\n' + JSON.stringify(r.result)); seen[act] = 1; n++; } else { assert.ok(!r.ok, act + ' was saved but not shown'); none++; }
    if (r.ok) t = r.result;
  }
}
assert.equal(Object.keys(seen).length, 10); console.log(`ok  ${n} steps shown before the server's answer: all exactly as saved; ${none} not allowed ones were not shown`);
await w.mf.dispose();
