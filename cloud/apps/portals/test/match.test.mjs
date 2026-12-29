// Putting the logins of the apps together by name (made-up people).
import assert from 'node:assert/strict';
import { fits, together } from '../src/match.js';
const p = (...n) => n.map((name, i) => ({ id: name + i, name, role: '' })), show = l => together(l).map(g => g.name + ': ' + Object.entries(g.logins).map(([a, x]) => a + (x.length > 1 ? 'x' + x.length : '')).sort().join(' '));
assert.deepEqual(show({ travalbook: p('Asha Verma'), inventory: p('Asha'), planner: p('ASHA V.'), attendance: p('Asha Verma', 'Ravi') }), ['Asha Verma: attendance inventory planner travalbook', 'Ravi: attendance']);
assert.deepEqual(show({ inventory: p('Asha'), attendance: p('Asha Verma', 'Asha Mehta') }).sort(), ['Asha Mehta: attendance', 'Asha Verma: attendance', 'Asha: inventory']); // could be both: not guessed
assert.deepEqual(show({ attendance: p('Raju', 'Raju'), inventory: p('Raju') }), ['Raju: attendancex2 inventory']); // the page asks which one
assert.deepEqual(show({ attendance: p('Asha', 'Asha Verma') }).length, 2); // the same app twice: two people
assert.equal(fits(['asha', 'v'], ['asha', 'verma']), true); assert.equal(fits(['ash'], ['asha']), false); assert.deepEqual(together({}), []);
assert.deepEqual(show({ travalbook: p('Surender Verma', 'Rani'), inventory: p('Surendra', 'Rany'), attendance: p('Surendra Lal Varma'), cashbook: p('MD Balveer'), shipment: p('Balaveer') }), ['Surendra Lal Varma: attendance inventory travalbook', 'Balaveer: cashbook shipment', 'Rany: inventory travalbook']); // spelled differently, a middle name, "MD"
for (const [a, b] of [['ram', 'romi'], ['anil', 'anita'], ['suman', 'sumit'], ['asha', 'usha']]) assert.equal(fits([a], [b]), false, a + ' ' + b);
console.log('ok  the same person in several apps is found by name, and nobody is guessed when two are possible');
