// portal-extension/logic.js: the items of Swiggy's debit notes, with made-up answers shaped like the real ones.
// A PO line carries the amount of the whole line, a debit note only one amount that is called "including tax" but may be either.
import assert from 'node:assert/strict';
import { swiggy } from '../../../../portal-extension/logic.js';
const B = 'https://x.instamart.in/v1/', now = Date.now(), m = v => ({ units: Math.floor(v), nanos: Math.round(v % 1 * 1e9) });
const line = (code, qty, price) => ({ external_item_code: code, description: 'Bag ' + code, qty, unit_cost_price_excluding_tax: m(price * qty), unit_cost_price_including_tax: m(price * qty * 1.18) });
const back = (code, q, a) => ({ external_item_code: code, item_attributes: { name: 'Bag ' + code }, qc_quantity_breakdown: { rejected_quantity: q }, 'total_qc_amount_breakdown.total_rejected_amount.amount_including_tax': a });
const PO = { P1: [line('A', 50, 200), line('B', 30, 100)], P2: [line('A', 100, 200)], P3: [line('A', 50, 200)], P4: [line('A', 0, 200)] };
const NOTE = { D1: ['P1', 3, [back('A', 2, 472), back('B', 1, 118)]], D2: ['P1', 2, [back('A', 2, 400)]], D3: ['P2', 1, [back('A', 1, 236)]], D4: ['P3', 1, [back('A', 1, 999)]], D5: ['P4', 1, [back('A', 1, 236)]] };
const ask = async (i, url, body) => {
  const f = JSON.parse(body).filters, rows = /listPurchaseOrderLines$/.test(url) ? PO[f.purchase_order_id] : /searchPurchaseReturnLines$/.test(url) ? NOTE[f.purchase_return_id][2]
    : /searchPurchaseReturns$/.test(url) ? Object.entries(NOTE).map(([id, [po, q, l]]) => ({ id, purchase_order_id: po, confirmation_date: now, qc_quantity_breakdown: { rejected_quantity: q }, 'total_qc_amount_breakdown.total_rejected_amount.amount_including_tax': l.reduce((a, x) => a + x['total_qc_amount_breakdown.total_rejected_amount.amount_including_tax'], 0) })) : [];
  return { status: 200, json: { data: { rows } } };
};
const r = await swiggy({ say() {}, ask, wait: async () => ({ i: 1, url: B + 'searchPurchaseOrders', body: '{"filters":{"brand_company_id":"b"}}', json: {} }) });
const items = no => r.dnLines.filter(x => x.dnNo === no).map(x => [x.upc, x.qty, x.amount]), total = no => r.dns.find(x => x.dnNo === no).amount;
assert.equal(r.dns.length, 5);
assert.deepEqual(items('D1'), [['A', 2, 400], ['B', 1, 100]]); assert.equal(total('D1'), 590); console.log('ok  amounts with GST: the items are found and saved without GST, the total stays');
assert.deepEqual(items('D2'), [['A', 2, 400]]); assert.equal(total('D2'), 472); console.log('ok  amounts without GST: the total gets the GST');
assert.deepEqual(items('D3'), [['A', 1, 200]]); console.log('ok  a PO of exactly 100 pieces reads as before');
assert.deepEqual([items('D4'), total('D4'), items('D5'), total('D5')], [[], 999, [], 236]); console.log('ok  a price that fits nothing, or a PO line without pieces: only the total, no guessed items');
