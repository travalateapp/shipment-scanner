// "Start from" on the Permissions screen in Portals: it only fills the screen in, nothing is saved by it. Levels as in engine.js: 1 view, 2 edit, 'part.tick': 1.
const TALK = { tasks: 2, feed: 2, chats: 2, sop: 1, po: 1 };
export default [
  { id: 'pack', name: 'Packing and dispatch', apps: { travalbook: TALK, shipment: { pack: 2, ships: 1, 'ships.box': 1, 'ships.labels': 1, 'ships.balance': 1, 'ships.pod': 1, stock: 1, labels: 2, stay: 2 }, inventory: { stock: 1, entry: 2, mine: 2 }, planner: { today: 1, orders: 1 } } },
  { id: 'store', name: 'Warehouse', apps: { travalbook: TALK, inventory: { stock: 1, entry: 2, mine: 2, all: 1, reports: 1, new: 2, pack: 2 }, shipment: { ships: 1, stock: 1, labels: 2 }, production: { material: 1, 'material.issue': 1, balance: 1, materials: 1, store: 2, cutstock: 1 } } },
  { id: 'make', name: 'Production', apps: { travalbook: TALK, production: { dash: 1, count: 1, 'count.c1': 1, repairs: 2, batches: 1, orders: 2, machines: 2, cutting: 2, cutstock: 2, material: 1, 'material.issue': 1, balance: 1, ledger: 1, alerts: 1 }, inventory: { stock: 1 } } },
  { id: 'plan', name: 'Planning and purchase', apps: { travalbook: { ...TALK, po: 2 }, planner: { today: 1, plan: 2, orders: 2, stock: 1 }, production: { dash: 1, orders: 1, cutting: 1, cutstock: 2, proj: 2, materials: 1, store: 2 }, inventory: { stock: 1, reports: 1 }, shipment: { ships: 1, stock: 1 } } },
  { id: 'money', name: 'Accounts', apps: { travalbook: TALK, cashbook: { book: 1, 'book.add': 1, reports: 1, requests: 1 }, shipment: { ships: 1, 'ships.balance': 1, 'ships.ro': 1, 'ships.tally': 1, 'ships.eway': 1, dn: 2, 'dn.tally': 1 }, attendance: { sum: 1, pay: 1, 'pay.split': 1, 'pay.export': 1, adv: 2 }, production: { payroll: 1, advances: 2, ledger: 1, store: 2 } } },
  { id: 'people', name: 'HR and attendance', apps: { travalbook: TALK, attendance: { today: 1, mark: 2, sum: 1, req: 2, entries: 2, staff: 2, hol: 2 } } },
  { id: 'look', name: 'View only', look: true, apps: {} },
];
