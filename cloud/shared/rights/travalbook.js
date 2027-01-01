import { ADMIN, may } from './engine.js';
const L = (need, fns) => Object.fromEntries(fns.trim().split(/\s+/).map(f => [f, need])), ANY = 'feed.v|chats.v', WRITE = 'feed.e|chats.e', conv = lv => a => (a[1] === 'feed' ? 'feed.' : 'chats.') + lv;
export default {
  parts: [
    { id: 'tasks', name: 'Tasks', what: 'Own tasks and those of their departments. Edit: add, change and do them', lv: 've', he: '#nbWrite' },
    { id: 'feed', name: 'Whiteboard', what: 'Posts for everybody. Edit: write', lv: 've', he: '#feedComposer [data-rin]', acts: [['cut', 'Send cuttings to Production']] },
    { id: 'chats', name: 'Chats', what: 'Their own chats and groups. Edit: write', lv: 've', he: '#chatComposer' },
    { id: 'sop', name: 'SOP', what: 'Their own daily steps. Edit: see all, make and change SOPs', lv: 've' },
    { id: 'po', name: 'PO tracker', what: 'The table beside the Whiteboard. Edit: add and change', lv: 've', hv: '#poBox .po-t', he: '#poBox_[data-p=add] #poBox_[data-p=del]' },
  ],
  note: 'Employees, departments, groups and Settings stay with admins. Which department somebody is in is set in TravalBook.',
  need: {
    ...L('', 'maintStatus maintImage needsBootstrap bootstrapFirstAdmin login logout validateSession appStart listDepartments listTaggableEmployees requestPasswordReset resetPasswordWithCode changeOwnPassword setMyStatus pushConfig webPushConfig registerDevice unregisterDevice chatSync chatDelivered lockSettings settingsPinStatus remindMe myReminders cancelReminder'),
    ...L(ADMIN, 'listAllDepartmentsForAdmin createDepartment renameDepartment listEmployees addEmployee updateEmployee setEmployeePassword setMeetLink chatSaveGroup getProductionLink setProductionLink getPushSettings savePushSettings testPush unlockSettings setSettingsPin setMaintenance setMaintenanceImage'),
    ...L('tasks.v', 'getTasksForDate searchTasks taskBoard getTaskCountsForMonth dailySummary myLists saveMyLists taskPhoto'), ...L('tasks.e', 'createTask saveTask taskAction reorderTasks deleteTask chatMakeTask'), chatTaskBriefs: 'tasks.v|' + ANY,
    chatOlder: conv('v'), chatRead: conv('v'), chatSend: conv('e'), ...L(ANY, 'chatSearch chatReact chatVote chatFile'), ...L(WRITE, 'chatPin chatDelete chatEdit'), chatSimilar: 'feed.e', chatSkus: 'feed.cut',
    sopDay: 'sop.v', sopStep: 'sop.v', ...L('sop.e', 'sopList saveSop deleteSop'), poList: 'po.v', poSkus: 'po.e', poOrders: 'po.e', poAdd: 'po.e', poSet: 'po.e', poRemove: 'po.e', '/upload': 'tasks.e|' + WRITE + '|sop.v', '/file': 'tasks.v|' + ANY,
  },
  // What the page asks for by itself: an empty answer instead of a refusal.
  soft: { taskBoard: [], getTasksForDate: [], searchTasks: [], getTaskCountsForMonth: {}, myLists: { lists: [], names: {}, places: {} }, dailySummary: { date: '', todo: 0, scheduled: 0, progress: 0, complete: 0, toAck: [], overdue: [], givenOpen: 0 }, chatTaskBriefs: [], chatSearch: [], chatSimilar: [], chatSkus: [], sopDay: { day: '', today: '', next: [], list: [] }, poList: { page: 0, pages: 1, total: 0, list: [] } },
  /** The Whiteboard and the chats come in one answer: only what this person may see stays in it. */
  seen(r, fn, out) {
    const ok = m => may(r, m.conv === 'feed' ? 'feed.v' : 'chats.v'); if (fn === 'chatSearch' && Array.isArray(out)) return out.filter(ok);
    if (fn !== 'chatSync' || !out || !out.msgs) return out; const keep = o => Object.fromEntries(Object.entries(o).filter(([c]) => ok({ conv: c }))); return { ...out, msgs: out.msgs.filter(ok), convs: r.chats ? out.convs : [], reads: keep(out.reads), delivered: keep(out.delivered) };
  },
  from: n => (n.role === 'admin' ? { full: true } : { tasks: 2, feed: 2, ...(n.perms.includes('cut') ? { 'feed.cut': 1 } : {}), chats: 2, sop: 1, po: 2 }),
  to: r => ({ role: 'employee', perms: r['feed.cut'] ? ['cut'] : [] }), full: { role: 'admin', perms: [] },
  change: { updateEmployee: a => [a[1], a[2] && a[2].role, a[2] && typeof a[2].canCut === 'boolean' ? (a[2].canCut ? ['cut'] : []) : undefined] },
};
