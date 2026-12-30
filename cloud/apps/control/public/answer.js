// What the robot answers: fixed rules over the figures of the page (facts() in page.js). No AI and no server.
const num = n => Math.round(n).toLocaleString('en-IN'), inr = n => '₹' + num(n), some = (n, one, many = one + 's') => num(n) + ' ' + (n === 1 ? one : many);
const pick = l => l[Math.floor(Math.random() * l.length)], first = (l, n, f) => l.slice(0, n).map(f).join('\n') + (l.length > n ? `\nand ${num(l.length - n)} more.` : '');

/* ── What it says ── */
/** The words of a question → { text, to: [tab, id], more: [other questions] }. f = facts() of page.js. */
export function answer(q, f) {
  const t = ' ' + String(q).toLowerCase().replace(/[^a-z0-9₹]+/g, ' ').trim() + ' ', has = re => re.test(t), N = f && f.notes, kind = k => f.list.filter(x => x.kind === k);
  if (!f) return { text: 'I am still reading the figures. Ask me again in a moment.' };
  // A SKU by its name or number: "stock of 2460 black"
  const words = t.trim().split(' '), digits = words.filter(w => /\d{3,}/.test(w)).map(w => w.match(/\d{3,}/)[0]), plain = s => ' ' + s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim() + ' ';
  const hits = f.skus.filter(s => (digits.length && digits.every(d => new RegExp('(^|\\D)' + d + '(\\D|$)').test(s.sku))) || (plain(s.sku).length > 5 && t.includes(plain(s.sku))));
  if (hits.length) {
    const colour = hits.filter(s => plain(s.sku).trim().split(' ').some(w => /^[a-z]{3,}$/.test(w) && words.includes(w))), l = colour.length ? colour : hits;
    return { text: first(l, 4, s => { const sold = (f.sold[s.sku] || []).filter(x => x[1] > 0), d = f.list.find(x => x.sku === s.sku && x.kind !== 'late'); return `${s.sku}: ${s.stock === null || s.stock === undefined ? 'stock not known' : num(s.stock) + ' in stock'}${d && d.days !== null ? `, lasts ${some(d.days, 'day')}` : ''}.${sold.length ? ' Sold in 7 days: ' + sold.map(x => `${x[0]} ${num(x[1])}`).join(', ') + '.' : ''}${d ? ` ${d.kind === 'make' ? 'Make' : 'Order'} ${num(d.qty)}.` : ''}`; }), to: ['sales'] };
  }
  if (has(/ (debit|dn|dns|note|notes|dispute|disputes|ticket|tickets|deduction|deductions) /)) {
    if (!N) return { text: 'The debit notes are still being read. Ask me again in a moment.' }; if (N.error) return { text: 'I could not read the debit notes: ' + N.error };
    if (!N.act.length) return { text: `${inr(N.open)} is open, and there is nothing for you to do.`, to: ['today', 'notes'] };
    const x = N.act[0]; return { text: `${inr(N.open)} is still open, ${some(N.act.length, 'note')} to act on.\nBiggest: ${x.platform} ${x.dn}, ${inr(x.open)}. ${x.why}`, to: ['today', 'notes'], more: N.stock.length ? ['Any stock to check?'] : [] };
  }
  if (has(/ stock .*check|check .*stock|missing /)) return N && N.stock ? { text: N.stock.length ? first(N.stock, 2, x => `${x.platform} ${x.dn}: ${x.why}`) : 'No returned stock looks wrong.', to: ['today', 'notes'] } : { text: 'The debit notes are still being read.' };
  if (has(/ (expire|expires|expiring|expiry|po|pos) /)) return { text: f.expiring.length ? `${some(f.expiring.length, 'PO')} ${f.expiring.length === 1 ? 'expires' : 'expire'} in 3 days:\n` + first(f.expiring, 3, x => `${x.portal} ${x.po}, ${x.location}, ${num(x.ordered || 0)} pieces`) : 'No open PO expires in the next 3 days.', to: ['pos'] };
  if (has(/ (late|vendor|vendors|supplier) /)) { const l = kind('late'); return { text: l.length ? first(l, 3, x => `${x.title}. ${x.why}`) : 'No vendor order is late.', to: ['today'] }; }
  if (has(/ (make|making|produce|production|karigar|jaipur) /)) { const l = kind('make'); return { text: f.error ? f.error : l.length ? `${some(l.length, 'thing')} to make. First:\n` + first(l, 3, x => `${x.sku}, ${num(x.qty)} pieces${x.days !== null ? ` (stock lasts ${some(x.days, 'day')})` : ''}`) : 'Nothing new to make in Jaipur.', to: ['today'] }; }
  if (has(/ (order|buy|purchase|reorder) /)) { const l = kind('buy'); return { text: f.error ? f.error : l.length ? `${some(l.length, 'thing')} to order. First:\n` + first(l, 3, x => `${x.sku}, ${num(x.qty)} pieces`) : 'Nothing new to order from vendors.', to: ['today'] }; }
  if (has(/ (ship|shipping|shipment|send|dispatch) /)) return { text: f.ship.length ? 'To ship in the next 30 days:\n' + first(f.ship, 6, x => `${x.platform}: ${num(x.total)} pieces`) : 'Nothing to ship is planned.', to: ['today'] };
  if (has(/ (ad|ads|acos|campaign|campaigns|bid|bids|keyword|keywords) /)) return { text: f.stop ? 'Ads are stopped. Switch them on in Settings.' : f.ads.length ? `${some(f.ads.length, 'ad change')} to answer. First:\n` + first(f.ads, 2, x => `${x.platform}: ${x.title}`) : 'No ad changes to answer.', to: ['ads'] };
  if (has(/ (sale|sales|sold|selling|best) /)) { const l = Object.entries(f.sold).map(([s, p]) => [s, p.reduce((n, x) => n + x[1], 0)]).filter(x => x[1] > 0).sort((a, b) => b[1] - a[1]); return { text: l.length ? 'Best sellers of the last 7 days (Blinkit, Zepto, Swiggy):\n' + first(l, 4, x => `${x[0]}: ${num(x[1])}`) : 'No sales were read yet.', to: ['sales'] }; }
  if (has(/ (urgent|today|first|important|status|summary|now|what s up|to do|todo|start) /)) {
    const l = []; if (f.expiring.length) l.push([`${some(f.expiring.length, 'PO')} about to expire`, 'today']); const late = kind('late'), low = f.list.filter(x => x.kind !== 'late' && x.days !== null && x.days <= 7);
    if (low.length) l.push([`${some(low.length, 'SKU')} with stock for a week or less`]); if (N && N.act && N.act.length) l.push([`${some(N.act.length, 'debit note')} to act on, ${inr(N.open)} open`]); if (late.length) l.push([some(late.length, 'late vendor order')]); if (f.todo) l.push([`${num(f.todo)} on your to-do list`]); if (f.ads.length) l.push([some(f.ads.length, 'ad change') + ' to answer']);
    return { text: l.length ? 'In this order:\n' + l.map((x, i) => `${i + 1}. ${x[0]}`).join('\n') : 'All clear. Nothing is waiting for you.', to: ['today'], more: ['Debit notes', 'What to make?'] };
  }
  if (has(/ (thanks|thank|thankyou|shukriya|dhanyavad|good|great|nice|well done) /)) return { text: pick(['Happy to help!', 'Any time. Back to work!', 'Thank you! Beep.']), mood: 'glad' };
  if (has(/ (hi|hello|hey|namaste|morning|evening) /)) return { text: 'Hello Pramil! What shall I look up?', mood: 'wave', more: ['What is urgent?', 'Debit notes'] };
  if (has(/ (who|name|you|robot|help|can) /)) return { text: 'I read what is on this page and answer from it. Ask me about debit notes, stock of a SKU, what to make or order, POs, ads or sales.', more: ['What is urgent?', 'Best sellers'] };
  return { text: 'I did not understand that. I know debit notes, stock of a SKU, what to make or order, POs, ads and sales.', mood: 'puzzled', more: ['What is urgent?', 'Debit notes'] };
}
