// PO tracker (beside the Whiteboard): the vendor orders everybody follows until they are received.
// SKUs come from the Inventory App and the PO quantity and date from Projections → Order, both through the Production app.
// It only keeps its own list: nothing is written to the Inventory or the Production app.
import { change, kvGet, kvPut, nowIso, row, rows, uuid, write } from '../../../shared/lib.js';
import { requireSession } from './people.js';
import { productionCall } from './chat.js';

const PAGE = 10, MAX = 1000000, STATES = ['ordered', 'dispatched', 'received'];
const toRow = r => ({ id: r.id, sku: r.sku, poNo: r.po_no, poQty: r.po_qty, poDate: r.po_date, dispatchDate: r.dispatch_date, deliveryQty: r.delivery_qty, status: r.status, receivedQty: r.received_qty, by: r.created_by });
const clean = s => String(s || '').replace(/\s+/g, ' ').trim();
function day(v, what) {
  const s = String(v || ''), t = /^20\d{2}-\d{2}-\d{2}$/.test(s) ? Date.parse(s + 'T00:00:00Z') : NaN;
  if (isNaN(t) || new Date(t).toISOString().slice(0, 10) !== s) throw new Error('Choose the ' + what + '.');
  return s;
}
function pieces(v, what) {
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > MAX) throw new Error('Enter the ' + what + ' in whole pieces.');
  return n;
}

/** Ten at a time, the order placed last on top. */
export async function poList(cx, token, page) {
  await requireSession(cx, token);
  const total = (await row(cx, 'SELECT COUNT(*) AS c FROM po_rows WHERE active = 1')).c, pages = Math.max(1, Math.ceil(total / PAGE));
  page = Math.min(Math.max(0, Math.floor(Number(page)) || 0), pages - 1);
  return { page, pages, total, list: (await rows(cx, 'SELECT * FROM po_rows WHERE active = 1 ORDER BY po_date DESC, n DESC LIMIT ? OFFSET ?', PAGE, page * PAGE)).map(toRow) };
}
export async function poSkus(cx, token) {
  await requireSession(cx, token);
  const hit = await kvGet(cx, 'inv_skus');
  if (hit) return JSON.parse(hit);
  const skus = ((await productionCall(cx, { action: 'inventorySkus' })).skus || []).map(clean).filter(Boolean);
  if (skus.length) await kvPut(cx, 'inv_skus', JSON.stringify(skus), 600);
  return skus;
}
const vendorOrders = async (cx, sku) => (await productionCall(cx, { action: 'vendorOrders', sku })).orders || [];
/** The orders of one SKU, newest first. here = already in the tracker. */
export async function poOrders(cx, token, sku) {
  await requireSession(cx, token);
  const list = await vendorOrders(cx, clean(sku)), have = new Set((await rows(cx, "SELECT order_id FROM po_rows WHERE active = 1 AND order_id <> ''")).map(r => r.order_id));
  return list.map(o => ({ id: String(o.id), poNo: String(o.poNo || ''), qty: Number(o.qty) || 0, date: String(o.date || ''), vendor: String(o.vendor || ''), due: String(o.due || ''), received: Number(o.received) || 0, note: String(o.note || ''), done: o.status === 'RECEIVED', here: have.has(String(o.id)) }));
}
/** x: { sku, orderId } takes the quantity and date of that order; { sku, qty, date } is typed by hand. */
export async function poAdd(cx, token, x) {
  await requireSession(cx, token); x = x || {};
  const sku = clean(x.sku).slice(0, 120), orderId = String(x.orderId || '');
  if (!sku) throw new Error('Choose the SKU.');
  const o = orderId ? (await vendorOrders(cx, sku)).find(y => String(y.id) === orderId) : null;
  if (orderId && !o) throw new Error('This order is no longer in Projections. Choose again.');
  const qty = pieces(o ? o.qty : x.qty, 'PO quantity'), date = day(o ? o.date : x.date, 'PO date');
  return write(cx, async () => {
    const emp = await requireSession(cx, token), id = uuid(), at = nowIso();
    if (o && await row(cx, 'SELECT id FROM po_rows WHERE order_id = ? AND active = 1', orderId)) throw new Error('This order is already in the PO tracker.');
    change(cx, 'INSERT INTO po_rows (id, sku, order_id, po_no, po_qty, po_date, created_by, created_at, updated_by, updated_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)', id, sku, orderId, o ? String(o.poNo || '') : '', qty, date, emp.id, at, emp.id, at);
    return { id };
  });
}
/** One cell: { dispatchDate } · { deliveryQty } ('' empties either) · { status, receivedQty }: received needs its quantity. */
export const poSet = (cx, token, id, x) => write(cx, async () => {
  const emp = await requireSession(cx, token), r = await row(cx, 'SELECT * FROM po_rows WHERE id = ? AND active = 1', String(id)); x = x || {};
  if (!r) throw new Error('This line was removed from the PO tracker.');
  if (x.dispatchDate !== undefined) r.dispatch_date = x.dispatchDate ? day(x.dispatchDate, 'dispatch date') : '';
  if (x.deliveryQty !== undefined) r.delivery_qty = x.deliveryQty === '' ? 0 : pieces(x.deliveryQty, 'delivery quantity');
  if (x.status !== undefined) {
    if (!STATES.includes(x.status)) throw new Error('Unknown status.');
    r.received_qty = x.status === 'received' ? pieces(x.receivedQty, 'received quantity') : 0; r.status = x.status;
  }
  change(cx, 'UPDATE po_rows SET dispatch_date = ?, delivery_qty = ?, status = ?, received_qty = ?, updated_by = ?, updated_at = ? WHERE id = ?', r.dispatch_date, r.delivery_qty, r.status, r.received_qty, emp.id, nowIso(), r.id);
  return toRow(r);
});
/** Admins, and whoever added the line. */
export const poRemove = (cx, token, id) => write(cx, async () => {
  const emp = await requireSession(cx, token), r = await row(cx, 'SELECT * FROM po_rows WHERE id = ? AND active = 1', String(id));
  if (!r) return true;
  if (emp.role !== 'admin' && r.created_by !== emp.id) throw new Error('Only an admin or the person who added it can remove this line.');
  change(cx, 'UPDATE po_rows SET active = 0, updated_by = ?, updated_at = ? WHERE id = ?', emp.id, nowIso(), r.id);
  return true;
});
