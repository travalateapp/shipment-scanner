// Only for the rehearsal on a copy of the Blinkit Sheet (tools/move.mjs planner rehearse): makes, changes and removes ROs at random, as an admin would.
export async function play(book, seed, n) {
  if (book.live) throw new Error('Not on the live app.');
  let x = seed * 7919; const R = () => ((x = (x * 1103515245 + 12345) % 2147483648) / 2147483648), I = k => Math.floor(R() * k), pick = a => a[I(a.length)], maybe = p => R() < p, day = k => new Date(Date.now() + 198e5 + k * 864e5).toISOString().slice(0, 10);
  const user = { id: 'rehearsal', name: 'Rehearsal', role: 'Super Admin' }, E = book.eng, done = {}, token = 'rehearsal-' + crypto.randomUUID(), sheet = ['startMonth', 'addWarehouseBlock', 'applyGroupMove'];
  E.cache.set('tok_' + token, { v: user.id, until: Date.now() + 36e5 }); const as = () => E.cache.set('usr_rehearsal', { v: JSON.stringify({ row: 0, ...user, active: true }), until: Date.now() + 36e5 });
  const go = async (fn, ...args) => { as(); const r = JSON.parse(await book.exec(JSON.stringify({ fn, args: [token, ...args] }), 'rehearsal')); const k = fn + (r.ok ? '' : ' refused'); done[k] = (done[k] || 0) + 1; if (!r.ok && !/not found|No such|permission|already|Nothing/i.test(r.error)) (done.errors = done.errors || []).push(fn + ': ' + r.error.replace(/\d{5,}/g, '#').slice(0, 140)); return r.result; };
  const boot = await go('getBoot'), items = boot.skus.filter(s => s.active && s.group && s.item), whs = boot.warehouses, open = async () => (await go('listROs', { from: day(-40), to: day(20) })).filter(r => ['Planned', 'Created'].includes(r.status) && r.tabs !== 'Log only'); let no = 990000 + seed * 100;
  const lines = w => Array.from({ length: 1 + I(6) }, () => pick(items)).filter((y, i, z) => z.indexOf(y) === i).map(it => ({ wh: w, item: it.item, sku: it.sku, name: it.name, group: it.group, qty: 10 + I(20) * 5 }));
  for (let i = 0; i < n; i++) {
    const act = I(20);
    if (act < 7) await go('createROs', { lines: maybe(.7) ? lines(pick(whs)) : [...lines(pick(whs)), ...lines(pick(whs))], roDate: day(-I(3)), status: pick(['Planned', 'Created']), source: 'Plan', appt: maybe(.4) ? day(3 + I(9)) : '', roNo: maybe(.3) ? String(++no) : '', merged: maybe(.3) });
    else if (act < 9) await go('importPdfRO', { roNo: String(++no), roDate: day(-1), roAt: Date.now() - 1e6, expiry: day(9), wh: pick(whs), lines: lines('').map(l => ({ item: l.item, qty: l.qty })) }, [], false);
    else if (act < 12) { const r = pick(await open()); if (r) await go('updateROLine', r.key, pick([{ qty: 5 + I(90) }, { status: 'Cancelled' }, { notes: 'rehearsal' }])); }
    else if (act < 16) { const r = pick(await open()); if (r) await go('updateBatch', r.batch, pick([{ roNo: String(++no), status: 'Created' }, { appt: day(I(9)) }, { status: 'Delivered', deliveredOn: day(-I(6)) }, { status: 'Shipped', shippedOn: day(-1) }, { status: 'Cancelled' }, { dispatch: day(I(5)) }])); }
    else if (act === 16) await go('compactMonthTabs'); else if (act === 17) await go('syncShipments', true); else if (act === 18) await go('tidyPending'); else await go('syncMonthTabs');
  }
  if (seed % 5 === 1) await go('applyGroupMove', [{ ...pick(items), group: pick(['TBI', 'TBO']) }]); if (seed % 5 === 2) await go('orderWarehouseBlocks', whs.slice().sort(() => R() - .5)); if (seed % 5 === 3) await go('addWarehouseBlock', { wh: 'Rehearsal Town ' + seed, from: whs[0], groups: ['TBI', 'TBO'] });
  if (seed % 5 === 4 && !boot.months.some(m => /Jan 2027/.test(m))) await go('startMonth', '2027-01');
  E.cache.delete('tok_' + token); E.cache.delete('usr_rehearsal'); void sheet; return done;
}
