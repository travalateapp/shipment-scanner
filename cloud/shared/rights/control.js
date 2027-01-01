import { ADMIN, may } from './engine.js';
const L = (need, fns) => Object.fromEntries(fns.trim().split(/\s+/).map(f => [f, need])), SEE = 'today.v|ads.v|profit.v|sales.v|pos.v|set.e';
export default {
  parts: [
    { id: 'today', name: 'Today', what: 'The morning list with costs and profit. Edit: say yes and no', lv: 've', he: '[data-now=today]_[data-yes] [data-now=today]_[data-no] [data-now=today]_#ally' },
    { id: 'ads', name: 'Ads', what: 'Spend, ACOS and suggestions. Edit: answer them, upload reports', lv: 've', he: '[data-now=ads]_[data-yes] [data-now=ads]_[data-no] [data-now=ads]_#ally [data-rm] [data-unmap] [data-map]' },
    { id: 'profit', name: 'Profit', what: 'Cost and profit of every SKU. Edit: change prices and costs', lv: 've', he: '#many #addS [data-cost]' },
    { id: 'sales', name: 'Sales', what: 'Sales and stock on the portals', lv: 'v' },
    { id: 'pos', name: 'POs', what: 'POs of the portals. Edit: enter them in our Sheet', lv: 've', he: '#enter' },
    { id: 'set', name: 'Settings', what: 'The daily reading and its computers', lv: 'e' },
  ],
  need: {
    home: '', board: SEE, notes: 'today.v', poList: 'pos.v', poLines: 'pos.v', poCheck: 'pos.e', poAdd: 'pos.e', ...L('today.e|ads.e', 'approve reject done again undo'), report: 'today.v|ads.v|profit.v', saveLimits: 'profit.e|ads.e|set.e', setStop: 'ads.e', ...L('profit.e', 'savePlatform saveSku saveMany'),
    ...L('ads.e', 'mapCampaign saveReport removeReport'), setDaily: 'set.e', readNow: 'set.e|today.e', addComputer: 'set.e', removeComputer: 'set.e', '/upload': ADMIN, '/file': ADMIN,
  },
  /** Costs and profit are not sent to somebody who only sees Sales or POs. */
  seen: (r, fn, out) => (fn !== 'board' || may(r, 'today.v|ads.v|profit.v') ? out : { ...out, prod: { list: [] }, prices: [], skus: [], campaigns: [], reports: [], decisions: [], portals: { ...out.portals, rates: [], payouts: [] } }),
  from: () => ({ full: true }), to: () => ({ role: 'staff', perms: [] }), full: { role: 'staff', perms: [] }, change: {},
};
