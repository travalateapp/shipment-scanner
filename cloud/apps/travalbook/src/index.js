// TravalBook: what this app can do. Everything around it (requests, files, copying, backup) is in shared/.
import { base64File, pick, portalLink, server } from '../../../shared/server.js';
import * as people from './people.js';
import * as tasks from './tasks.js';
import * as lists from './lists.js';
import * as chat from './chat.js';
import * as push from './push.js';
import * as settings from './settings.js';
import * as maintenance from './maintenance.js';
import * as timed from './timed.js';
import * as sop from './sop.js';
import * as po from './po.js';
import cat from '../../../shared/rights/travalbook.js';
import { afterImport, backupInfo, sheets } from './sheets.js';

const app = {
  name: 'TravalBook', portal: people.portal, rights: { cat, ...people.rights },
  /** Only these can be called from outside: the same 68 names as in Code.gs, the Tasks board's own lists, SOP and the PO tracker. */
  api: {
    ...pick(people, 'needsBootstrap bootstrapFirstAdmin login logout validateSession listDepartments listAllDepartmentsForAdmin createDepartment renameDepartment listEmployees addEmployee updateEmployee setEmployeePassword changeOwnPassword listTaggableEmployees requestPasswordReset resetPasswordWithCode appStart setMyStatus setMeetLink'),
    ...pick(tasks, 'getTasksForDate searchTasks createTask taskBoard saveTask taskAction reorderTasks deleteTask getTaskCountsForMonth dailySummary chatTaskBriefs'),
    ...pick(lists, 'myLists saveMyLists'),
    ...pick(chat, 'chatSync chatOlder chatRead chatSend chatSimilar chatReact chatVote chatPin chatDelete chatMakeTask chatSearch chatSaveGroup chatSkus chatEdit chatDelivered'),
    ...pick(push, 'pushConfig webPushConfig registerDevice unregisterDevice'),
    ...pick(settings, 'getProductionLink setProductionLink getPushSettings savePushSettings testPush settingsPinStatus unlockSettings setSettingsPin lockSettings'),
    ...pick(maintenance, 'maintStatus maintImage setMaintenance setMaintenanceImage'),
    ...pick(sop, 'sopDay sopStep sopList saveSop deleteSop'),
    ...pick(po, 'poList poSkus poOrders poAdd poSet poRemove'),
    ...pick(timed, 'remindMe myReminders cancelReminder'),
    chatFile: base64File(chat.findChatFile), taskPhoto: base64File(tasks.findTaskPhoto),
  },
  /** These change nothing, so a repeat needs no protection. */
  reads: `maintStatus maintImage needsBootstrap taskBoard myLists searchTasks taskPhoto chatFile chatSync chatOlder chatTaskBriefs chatSearch chatSimilar chatSkus getTasksForDate getTaskCountsForMonth dailySummary appStart
    listDepartments listTaggableEmployees listEmployees listAllDepartmentsForAdmin validateSession pushConfig webPushConfig getPushSettings getProductionLink settingsPinStatus myReminders sopDay sopList poList poSkus poOrders`,
  user: people.requireSession,
  file: (cx, token, q) => (q('task') ? tasks.findTaskPhoto(cx, token, q('task'), q('at'), q('i')) : chat.findChatFile(cx, token, q('msg'), q('i'))),
  sheets, afterImport, backupInfo,
  tick: timed.tick,
};
export default server(app);
export const PortalLink = portalLink(app);
