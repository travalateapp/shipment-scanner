// Date as Apps Script sees it in a script set to India time: getDate(), setHours(), new Date(2026, 11, 24) … are India time.
// A Cloudflare server itself always works in UTC. India has no summer time, so the difference is always 5 h 30 min.
const TZ = 330 * 60000, HAS_ZONE = /(?:Z|[+-]\d\d:?\d\d|\b(?:GMT|UTC)\b.*|\([^)]*\))\s*$/i, DAY_ONLY = /^\s*[+-]?\d{4,6}(?:-\d\d(?:-\d\d)?)?\s*$/;
const read = s => { const t = Date.parse(s); return isNaN(t) || DAY_ONLY.test(s) || (HAS_ZONE.test(s) && !/^\d{1,2}-/.test(s)) ? t : t - TZ; };
export class IstDate extends Date {
  constructor(...a) {
    if (!a.length) super(Date.now());
    else if (a.length > 1) super(Date.UTC(...a) - TZ);
    else super(a[0] instanceof Date ? a[0].getTime() : typeof a[0] === 'string' ? read(a[0]) : a[0]);
  }
  static parse(s) { return read(String(s)); }
  getTimezoneOffset() { return -330; } getYear() { return this.getFullYear() - 1900; }
  toDateString() { return new Date(this.getTime() + TZ).toDateString(); }
  toTimeString() { return new Date(this.getTime() + TZ).toISOString().slice(11, 19) + ' GMT+0530 (India Standard Time)'; }
  toString() { return isNaN(this) ? 'Invalid Date' : this.toDateString() + ' ' + this.toTimeString(); }
  [Symbol.toPrimitive](hint) { return hint === 'number' ? this.getTime() : this.toString(); }
}
for (const p of ['FullYear', 'Month', 'Date', 'Day', 'Hours', 'Minutes', 'Seconds', 'Milliseconds']) {
  IstDate.prototype['get' + p] = function () { return new Date(this.getTime() + TZ)['getUTC' + p](); };
  if (p !== 'Day') IstDate.prototype['set' + p] = function (...a) { const x = new Date(this.getTime() + TZ); x['setUTC' + p](...a); return this.setTime(x.getTime() - TZ); };
}
for (const p of ['toLocaleString', 'toLocaleDateString', 'toLocaleTimeString']) IstDate.prototype[p] = function (l, o) { return Date.prototype[p].call(this, l, { timeZone: 'Asia/Kolkata', ...o }); };
