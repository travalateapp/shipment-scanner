// TravalBook's Sheet tabs and the tables they belong to (see shared/sheets.js).
import { cell } from '../../../shared/sheets.js';
import { metas, row } from '../../../shared/lib.js';

const T = 'text', json = (c, d) => [c, 'json', d];
export const sheets = {
  Departments: { table: 'departments', key: 'ID', cols: { ID: 'id', Name: 'name', CreatedAt: 'created_at' } },
  Employees: { table: 'employees', key: 'ID', secret: ['PasswordHash', 'Salt'], cols: { ID: 'id', Name: 'name', Email: 'email', PasswordHash: 'password_hash', Salt: 'salt', Role: 'role', Departments: json('departments', '[]'), Active: ['active', 'on'], CanCut: ['can_cut', 'bool'], Status: 'status', CreatedAt: 'created_at' } },
  Sessions: { table: 'sessions', key: 'Token', private: true, pages: 'offset', cols: { Token: 'token', EmployeeId: 'employee_id', CreatedAt: 'created_at', ExpiresAt: 'expires_at' } },
  Tasks: { table: 'tasks', key: 'ID', files: ['Log'], cols: { ID: 'id', DepartmentId: 'department_id', Date: ['date', 'date'], Status: ['status', T, 'todo'], SortOrder: ['sort_order', 'int'], Name: 'name', Priority: 'priority', Subtasks: json('subtasks', '[]'),
    AssignedTo: 'assigned_to', CreatedBy: 'created_by', DueDate: ['due_date', 'date'], CreatedAt: 'created_at', UpdatedAt: 'updated_at', ScheduledFor: ['scheduled_for', 'when'], Acked: ['acked', 'bool'], DueTime: 'due_time', Amount: ['amount', 'num'], Money: 'money', Repeat: 'repeat', Private: ['private', 'bool'], Log: json('log', '[]') },
  extra: { last_log_at: `COALESCE(json_extract(CASE WHEN ${cell('Log')} = '' THEN '[]' ELSE ${cell('Log')} END, '$[#-1].at'), '')` } },
  BoardLists: { table: 'board_lists', key: 'EmployeeId', pages: 'offset', cols: { EmployeeId: 'employee_id', Data: json('data', '{}') } },
  Sops: { table: 'sops', key: 'ID', cols: { ID: 'id', Name: 'name', People: json('people', '[]'), Days: 'days', From: ['from_time', 'clock'], To: ['to_time', 'clock'], Since: ['since', 'when'], Told: ['told', 'date'], Active: ['active', 'on'], CreatedBy: 'created_by', CreatedAt: 'created_at', UpdatedAt: 'updated_at', Dates: json('dates', '[]') } },
  SopRuns: { table: 'sop_runs', key: 'ID', cols: { ID: 'id', SopId: 'sop_id', Day: ['day', 'date'], Name: 'name', People: json('people', '[]'), From: ['from_time', 'clock'], To: ['to_time', 'clock'], State: 'state', Log: json('log', '[]') } },
  PoTracker: { table: 'po_rows', key: 'ID', cols: { ID: 'id', SKU: 'sku', OrderId: 'order_id', PoNo: 'po_no', PoQty: ['po_qty', 'int'], PoDate: ['po_date', 'date'], DispatchDate: ['dispatch_date', 'date'], DeliveryQty: ['delivery_qty', 'int'], Status: ['status', T, 'ordered'], ReceivedQty: ['received_qty', 'int'], Active: ['active', 'on'], CreatedBy: 'created_by', CreatedAt: 'created_at', UpdatedBy: 'updated_by', UpdatedAt: 'updated_at' } },
  Conversations: { table: 'conversations', key: 'ID', cols: { ID: 'id', Type: ['type', T, 'group'], Name: 'name', Members: json('members', '[]'), CreatedBy: 'created_by', CreatedAt: 'created_at' } },
  ChatMessages: { table: 'messages', key: 'ID', files: ['Attachments'], cols: { ID: 'id', ConvId: 'conv', Seq: ['seq', 'int'], CSeq: ['cseq', 'int'], FromId: 'from_id', Kind: ['kind', T, 'msg'], Text: 'text', ReplyTo: 'reply_to', Mentions: json('mentions', '{"people":[],"depts":[]}'), Attachments: json('att', '[]'),
    TaskIds: json('task_ids', '[]'), Similar: json('similar', '[]'), Cuttings: json('cuttings', '[]'), Poll: 'poll', Reactions: json('reactions', '{}'), Pinned: ['pinned', 'bool'], Deleted: ['deleted', 'bool'], CreatedAt: 'created_at', EditedAt: 'edited_at' },
  extra: { att_names: `COALESCE((SELECT lower(group_concat(json_extract(a.value, '$.name'), char(10))) FROM json_each(CASE WHEN ${cell('Attachments')} = '' THEN '[]' ELSE ${cell('Attachments')} END) a), '')` } },
  ChatReads: { table: 'chat_reads', key: 'ConvId', pages: 'offset', cols: { ConvId: 'conv', EmployeeId: 'employee_id', LastSeq: ['last_seq', 'int'], DeliveredSeq: ['delivered_seq', 'int'] } },
  Devices: { table: 'devices', key: 'Token', private: true, pages: 'offset', cols: { Token: 'token', EmployeeId: 'employee_id', UpdatedAt: 'updated_at' } },
  Reminders: { table: 'reminders', key: 'ID', cols: { ID: 'id', EmployeeId: 'employee_id', At: 'at', Text: 'text', Ref: 'ref', CreatedAt: 'created_at', Done: ['done', 'bool'] } },
};
/** The message counter starts far above any number a phone has seen, so every phone fetches what is new. */
export const afterImport = async (cx, body) => ({ chat_seq: (await row(cx, 'SELECT COALESCE(MAX(seq), 0) AS s FROM messages')).s + 1000000, task_ver: Date.now(), meet_link: body.meet || '' });
/** For going back: the old app needs a higher counter for the same reason. */
export const backupInfo = async cx => { const m = await metas(cx, 'chat_seq', 'meet_link'); return { chat_seq: Number(m.chat_seq) + 1000, meet_link: m.meet_link }; };
