# Travalate Daily Task Sheet (Google Apps Script)

Daily task sheet per department: To do / In progress / Complete, subtasks, deadlines, calendar, dashboard,
inbox messages, employee logins (email + password, stored hashed) and admin settings. `doPost` serves the
Android app ([`dailytask-android/`](../dailytask-android/README.md)), so the web app must be deployed with
**Who has access: Anyone**.

| File in Apps Script | File here |
|---|---|
| `Code.gs` (everything combined in one file) | `Code.gs` |
| HTML file `Index` | `Index.html` |

`emergencyResetMyPassword()` has its password written as `XXXX` here. Only type a real one in the Apps Script
editor when you need to run it, then remove it again.

## Whiteboard and Chats

- **📝 Whiteboard**: a shared "What's on your mind" feed. Type `@` to tag people or departments: every post that
  tags someone makes a task for them (similar open tasks are shown too, and the task is still made). Admins can
  post 📢 announcements (pinned for everyone). Posts take photos, files, voice notes and polls, and can be liked,
  replied to, pinned, deleted or turned into a task. A "Your day" card sums up your tasks and what is overdue.
- **`/` cuttings**: people allowed to send cuttings (admins, and employees with "Can send cuttings" ticked in
  Admin → Employees) type `/`, pick SKUs, enter pieces, and the lines are added to the **Production app's Cutting
  Room** (TODO, last in priority).
- **💬 Chats**: one-to-one chats for everyone, groups made by admins, with read ticks, replies, reactions,
  pins, photos, files, voice notes, polls and search.
- Chats refresh every few seconds while the app is open. Files are kept in the Drive folder
  "Travalate Daily Task Chat Files" and only opened through the app.
- Sheets added automatically: `Conversations`, `ChatMessages`, `ChatReads`; the Employees sheet gets a `CanCut` column.

### One-time setup after deploying this version

1. In the Apps Script editor, run `authorizeOnce` once and allow the new permission (sending cuttings to the
   Production app needs "connect to an external service").
2. In the Production sheet's **Settings** tab, fill the **Daily Task Secret** row with a long random text
   (the row is added by itself the first time it is called, if missing).
3. In the Daily Task Sheet, **Admin → Production app**: paste the Production web-app link (ends in `/exec`)
   and the same secret, then **Save and test**. The secret is kept in Script Properties, never in this repo.

## Task steps and who sees a task

- **Who sees it:** admins see every task. A task an admin gives to one person is seen only by that person (and
  admins). A task an admin gives to a department is seen by that department. Other tasks are seen by their
  department, as before. The creator and the assignee always see their task.
- **Steps:** every task starts as **To acknowledge**. The assignee (or, with no assignee, anyone in the department)
  presses **Acknowledge** and chooses **Start now** (→ In Progress) or **Schedule** for a date and time
  (→ Scheduled, then **Start** when it is time). In progress they add **progress pointers** (one per line) and
  finally **Complete** it. The creator or an admin can **Reopen** a completed task.
- Every step and change (acknowledged, scheduled, started, each progress pointer, completed, assignee/deadline/
  priority changes, subtask ticks) is kept with who and when in the task's **History** (🕘). Stored in the Tasks
  sheet's new `ScheduledFor` and `Log` columns.
