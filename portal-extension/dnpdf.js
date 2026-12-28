// Reads a Blinkit Discrepancy Note: its number, date, total and item lines.
// pages: per page a list of {s, x, y} (text and position). Returns null unless the lines add up to the note's own totals.
const n = s => parseFloat(String(s).replace(/,/g, ''));
export function readNote(pages) {
  const lines = [], all = pages.flat(), text = pages.map(p => [...p].sort((a, b) => b.y - a.y || a.x - b.x).map(i => i.s).join(' ')).join('\n');
  const no = /\bD\d+DN[A-Z0-9]+\b/.exec(text)?.[0] || '', ro = all.map(i => /^:?\s*(\d{12,16})$/.exec(i.s.trim())?.[1]).find(Boolean) || '';
  const d = /(\d{2})-([A-Z][a-z]{2})-(\d{4})/.exec(text), mon = d ? 'JanFebMarAprMayJunJulAugSepOctNovDec'.indexOf(d[2]) / 3 + 1 : 0;
  const total = n(/Total Payable\s*\(including tax\)\s*([\d,]+\.\d+)/.exec(text)?.[1]), sub = n(/Sub Total\s*\(excluding tax\)\s*([\d,]+\.\d+)/.exec(text)?.[1]);
  for (const p of pages) {
    const head = p.find(i => /^Reason/.test(i.s)), rem = p.find(i => /^Remark/.test(i.s)); if (head) readNote.x = [head.x, rem?.x];
    const [xr, xm] = readNote.x || [], end = Math.max(-1, ...p.filter(i => /Number of Items/.test(i.s)).map(i => i.y));
    const rows = p.filter(i => /^\d{11,14}$/.test(i.s.trim()) && i.y > end && p.filter(j => Math.abs(j.y - i.y) < 2 && j.x > i.x && /^[\d,]+(\.\d+)?$/.test(j.s.trim())).length >= 5).sort((a, b) => b.y - a.y);
    rows.forEach((r, k) => {
      const v = p.filter(j => Math.abs(j.y - r.y) < 2 && j.x > r.x && /^[\d,]+(\.\d+)?$/.test(j.s.trim()) && (!xr || j.x < xr - 2)).sort((a, b) => a.x - b.x).map(j => n(j.s)).slice(-5);
      // Reason and remark wrap over several lines around the row: take what is nearest to this row.
      const top = k ? (rows[k - 1].y + r.y) / 2 : r.y + 40, low = k < rows.length - 1 ? (rows[k + 1].y + r.y) / 2 : Math.max(end + 2, r.y - 40);
      const col = (a, b) => p.filter(j => j.x >= a - 6 && j.x < b - 6 && j.y <= top && j.y > low && !(head && j.y >= head.y - 30)).sort((a, b) => b.y - a.y || a.x - b.x).map(j => j.s.trim()).filter(Boolean).join(' ');
      lines.push({ upc: r.s.trim(), qty: v[0], rate: v[1], amount: v[2], gst: v[3], net: v[4], reason: xr ? col(xr, xm || 1e4) : '', remark: xm ? col(xm, 1e4) : '' });
    });
  }
  const sum = f => lines.reduce((a, l) => a + l[f], 0), ok = no && total >= 0 && lines.length > 0 && Math.abs(sum('net') - total) < 1 && (!(sub >= 0) || Math.abs(sum('amount') - sub) < 1);
  return ok ? { no, ro, date: d ? `${d[3]}-${String(mon).padStart(2, '0')}-${d[1]}` : '', total, lines } : null;
}
/** The notes print one word in several pieces. Pieces that touch on one line belong together. */
function join(items) {
  const out = [];
  items.sort((a, b) => Math.abs(a.y - b.y) > 1 ? b.y - a.y : a.x - b.x).forEach(i => {
    const p = out.at(-1), gap = p && Math.abs(p.y - i.y) <= 1 ? i.x - p.e : 99;
    if (gap > -3 && gap < 5) { p.s += (gap > 1.2 && !/\s$/.test(p.s) && !/^\s/.test(i.s) ? ' ' : '') + i.s; p.e = i.e; } else out.push({ ...i });
  });
  return out.map(i => ({ ...i, s: i.s.replace(/\s+/g, ' ').trim() }));
}
export async function pagesOf(pdfjs, data) {
  const doc = await pdfjs.getDocument({ data, isEvalSupported: false }).promise, out = [];
  for (let k = 1; k <= doc.numPages; k++) out.push(join((await (await doc.getPage(k)).getTextContent()).items.filter(i => i.str && i.str.trim()).map(i => ({ s: i.str, x: i.transform[4], y: i.transform[5], e: i.transform[4] + i.width }))));
  await doc.destroy?.(); return out;
}
