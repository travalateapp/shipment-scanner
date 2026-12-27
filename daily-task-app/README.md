# TravalBook (Google Apps Script)

> **Moved to Cloudflare on 24 Dec 2026.** `Index.html` is still the source of the page; the server is `cloud/apps/travalbook/`. `Code.gs` is the closed old server.

TravalBook — daily tasks per department: To do / In progress / Complete, subtasks, deadlines, calendar,
whiteboard and chats, employee logins (email + password, stored hashed) and admin settings. `doPost` serves the
Android app ([`dailytask-android/`](../dailytask-android/README.md)), so the web app must be deployed with
**Who has access: Anyone**.

| File in Apps Script | File here |
|---|---|
| `Code.gs` (everything combined in one file) | `Code.gs` |
| HTML file `Index` | `Index.html` |

`emergencyResetMyPassword()` has its password written as `XXXX` here. Only type a real one in the Apps Script
editor when you need to run it, then remove it again.

## Whiteboard and Chats

> Since 28 Dec 2026 the screens come from `new/` (see `new/README.md`): the app opens on **Home**. What follows describes the screens underneath.

- The app opens on the **📝 Whiteboard** (web and Android). Tabs: Whiteboard, Calendar, Tasks, Chats. There is no
  side menu: tap your initials (top right) for **Admin settings** (admins), **Change password** and **Log out**.
  Departments are managed in Admin settings → Departments.
- Tasks are made on the Whiteboard (tag someone with `@` in a post; tagging in a reply only notifies). A post that
  made tasks, with its replies, is shown only to the people who can see those tasks (tagged people, or the
  department; the giver; admins). Other posts are for everyone. The Tasks screen is a board: see below.
- Below "What's on your mind?", tasks show **as posts in the feed**, mixed with the posts by latest activity:
  who gave it to whom, the task, its step and the step buttons, with **▸ Progress** folded like comments (tap to
  open the timestamped history). A task made by tagging someone in a post shows its step and progress inside that
  post instead of a second card. The bar above the feed picks which tasks show: **Open**, **Mine**, **All** or
  **Hide** (remembered). Today's tasks plus open ones from earlier days are included.
- **💬 Comment** on any task card: anyone who can see the task can comment, at any step. The last two comments
  show under the card; tap Comment to see all and write one. Comments are kept in the task's `Log` (type
  `comment`, up to 500 characters) and show in its History too. The Log cell keeps the newest 150 entries and
  stays under Google Sheets' 50,000-character cell limit.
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
  "TravalBook Chat Files" and only opened through the app.
- Sheets added automatically: `Conversations`, `ChatMessages`, `ChatReads`; the Employees sheet gets a `CanCut` column.

### One-time setup after deploying this version

1. In the Apps Script editor, run `authorizeOnce` once and allow the new permission (sending cuttings to the
   Production app needs "connect to an external service").
2. In the Production sheet's **Settings** tab, fill the **Daily Task Secret** row with a long random text
   (the row is added by itself the first time it is called, if missing).
3. In TravalBook, **Admin → Production app**: paste the Production web-app link (ends in `/exec`)
   and the same secret, then **Save and test**. The secret is kept in Script Properties, never in this repo.

## The Tasks board

- **Quick add** ("What do you need to do?"): write it as you would say it, one task per line. It understands `@Name`
  (several too), today, tomorrow, weekdays, `15th`, `31 Dec`, `3pm`, `₹2,700` or `Rs 2700`, `every week` and
  `every month`. "Collect", "receive" or "refund" makes the money *to collect*. What it understood shows below the box.
  A first name two people share is asked, never guessed. **Form** opens the full form.
- **Views:** Board (To do, Doing, your own lists, Done today), By date, Calendar (both by deadline) and Done (last 45 days).
  A button per person, plus Assigned by me and Everyone, picks whose tasks show. The top shows what is due and the money
  to pay and to collect of the tasks shown.
- **Clicking a card opens it**: Mark Doing (a card under To do) or Mark Complete (a card you are doing), Edit, Delete, history, and the list it is in. On a computer cards can be
  dragged to another list or date, with Undo. Mark Doing, Mark Complete and Delete ask first. Only the person who made a
  task can delete it, not even an admin. Dragging follows the same rules as the buttons.
- **Your own lists** ("+ Add a list") are only yours: nobody else sees them and they change nothing for others. Table `board_lists`.
- **Own tasks** (made by you, for you alone) are completed without a note. All others still need one.
- **Acknowledge**, on the card or in the opened card, asks: start now (goes to Doing), start later, or schedule. Start later: seen, but it stays under To do and is not asked for again.
- **Repeating** (every week or month): completing it makes the next one, always after today. The 31st becomes the last
  day of a short month and comes back after it. Reopening takes the next one back if nobody touched it.
- **Private** (own tasks only): nobody else sees it in the app, not even admins. It stops being private when somebody is
  added. The nightly copy in Google Sheets does contain private tasks.

## Task steps and who sees a task

- **Who sees it:** admins see every task except private ones. A task tagged to people (by anyone) is seen only by those people, its
  creator and admins, not the rest of the department. A task given to a department is seen by that department.
- **Who works it:** tagged to one or more people → **only those people, or an admin** (not the rest of their department). Change them with **Edit task** in the opened card.
  Tagged to a department → anyone in that department, or an admin. Tagging several people in one Whiteboard post
  makes **one shared task** for all of them (`AssignedTo` then holds their ids joined by commas).
- **📹 Join Meet** (top bar, every screen) opens the meeting link anyone can set from the menu → Meet link.
- **👥 Whiteboard filter:** pick people to see only posts by them, tagging them or with their replies.
- **Steps:** every task starts as **To acknowledge** (shown in red on the Tasks screen and the Whiteboard until it
  is acknowledged). **Complete** needs a note of what was done, except for your own tasks (a photo is optional); that note stays shown
  with the completed task. Open tasks show their latest comment or update. The search box looks through tasks of
  every date (names, subtasks, comments and updates). Only the people tagged in it (for a department task: that
  department's people, not admins) can press **Acknowledge** and choose
  **Start now** (→ In Progress) or **Schedule** (→ Scheduled, then **Start**). Once **In Progress**, and also after
  **Complete**, they add **progress steps** (one per line, each timestamped). Each person can **✎ edit** or
  **🗑 delete** their own steps; the step then shows "edited" or "deleted" with that time. The creator or an admin
  can **Reopen** a completed task.
- **Details:** the people working a task can add, edit, tick and remove its details (subtasks). Only the creator
  or an admin can rename it, change its deadline or change who it is tagged to. Anyone else can do nothing.
- Every step and change (acknowledged, scheduled, started, each progress pointer, completed, assignee/deadline/
  priority changes, subtask ticks) is kept with who and when in the task's **History** (🕘). Stored in the Tasks
  sheet's new `ScheduledFor` and `Log` columns.
- **Editing text:** names, subtasks and steps are read-only until you tap **✎**, then **Save** (or Enter) or
  **Cancel** (or Esc).

## Order and passwords

- **No carry over.** A task stays on the day it was made and stays on the board until it is completed.
- **Order on the board:** what waits for your acknowledgement first, then the nearest deadline, then the newest.
- **🔑 Change password** (menu behind your initials, top right): enter the current password and the new one twice.
- **Forgot password?** on the log-in screen: enter your email, get a 6-digit code by email (it works for 10
  minutes, 5 tries), then set a new password. This logs the account out on all other phones and computers.
  The email is sent from the Google account that owns the script, so after deploying this version run
  `authorizeOnce` once more and allow "send email as you".
- Removed: the old Inbox, Me mode, Group by, Hide columns and the Desktop-only setting. The `Messages` and
  `DesktopOnly` columns stay in the sheet as a record but are no longer used.

## Push notifications (Android app, Firebase)

Lock-screen notifications, also with the app closed:

| What happens | Who gets it |
|---|---|
| A new task (tagged on the Whiteboard, made from a post, or given a new assignee on the Tasks screen) | The assignee, or the whole department when there is none |
| Acknowledged, scheduled, started, progress added, completed, reopened | The person who gave the task (and the assignee, if someone else did it) |
| A comment | The giver, the assignee (or the department) and everyone who commented before |
| Any Whiteboard post (📢 announcements included) | Everyone except the poster; a post that made tasks only to its tagged people ("New task" push) |
| A reply on the Whiteboard | The post's author, the others in that thread, and anyone tagged in the reply |
| A task still waiting for acknowledgement | Every 3 hours (8 am–9 pm), the people who must acknowledge it |
| A chat message (direct or group) | The other people in that chat; tapping opens the chat |

Nobody gets a push for their own action. Tapping a notification opens that task, post (with its replies) or chat. With the app on
screen there is no phone notification; the page refreshes and shows a short note instead (except **Send a test**,
which always shows as a phone notification). Notifications use the phone's normal notification sound and vibration.

**One-time setup (free).** Use one Firebase project:
1. In Firebase, create a project. Under **Project settings → Your apps**, add an **Android** app with the package
   name `com.travalate.dailytask`, and download **google-services.json**.
2. Under **Project settings → Service accounts**, use **Generate new private key** to download the key (.json).
3. In TravalBook, go to **Admin → Push notifications**, pick both files, then **Save** and **Send a test
   to my phone**.

The service-account key is kept only in Script Properties (`PUSH_SA`). Neither file goes into the repo or the APK:
the app gets its Firebase settings from the sheet after login. Phones are listed in the `Devices` sheet, and
phones that Google says are gone are removed by themselves.

## iPhone app (Home Screen web app)

iPhones use the same page, hosted on GitHub Pages in `dailytask/` (a copy of `Index.html` plus `sw.js`, the
manifest and icons). Admin → Push notifications shows the **iPhone link**
(`https://travalateapp.github.io/shipment-scanner/dailytask/?id=<deployment id>`).

1. Open the link in **Safari** → **Share** → **Add to Home Screen**, then open it from the Home Screen and log in.
2. Tap your initials → **🔔 Turn on notifications** → Allow. Needs iOS 16.4 or newer; notifications only work from
   the Home Screen app, not from a Safari tab.

**One-time Firebase setup for iPhones** (same Firebase project as Android):
1. **Project settings → Your apps → Add app → Web (</>)**, then copy the `firebaseConfig` snippet.
2. **Project settings → Cloud Messaging → Web Push certificates → Generate key pair**, then copy the key.
3. Paste both into **Admin → Push notifications → iPhone** and **Save**. They are kept only in Script Properties
   (`PUSH_WEB`).

iPhone notifications always show, even with the app open, because iOS requires it.

## Settings PIN

In **Admin settings**, the **Production app** and **Push notifications** tabs are hidden behind **🔒 More**, which
asks for the settings PIN (4–8 digits). The first time, an admin sets the PIN there. It is stored hashed in Script
Properties (`SETTINGS_PIN`) and checked by the server, not only the screen. The tabs lock again when Admin settings
is closed (or after 15 minutes). Five wrong PINs lock it for 15 minutes. **Change settings PIN** is at the bottom of
the Production app tab (needs the current PIN). **Forgot the PIN:** in the Apps Script editor open **Project
settings → Script properties**, delete `SETTINGS_PIN`, then set a new one in the app.

## Activity, status, reminders, digest and department channels

- **🔔 Activity** (bell, top right): everything that needs you from the last 14 days, newest first: @mentions (you or
  your department), replies to you, announcements, tasks given to you, and updates on tasks you give or work
  (comments, progress, acknowledged, started, completed…). Tasks waiting for your acknowledgement stay at the top.
  The red number counts what is new since you last opened it.
- **✎ Edit** a sent message: ⋯ menu on your own message. It then shows "edited". Tasks it made stay as they are.
- **⏰ Remind me**: on any message (⋯ menu) or task (⏰ in the task window): in 30 min, 1 hour, 3 hours, tomorrow
  10:00 or a picked time. A push arrives then; tapping it opens the message's chat or the task. **⏰ My reminders**
  (initials menu) lists and cancels them. Kept in the `Reminders` sheet.
- **🙂 Set status** (initials menu): On leave, In meeting, At warehouse, Out on field, At lunch, Busy, Working from
  home, Off sick, or your own text, optionally clearing itself (in 1 hour, end of today/tomorrow, a date). Shown next
  to your name on posts, chats and tasks. Kept in the Employees sheet's `Status` column.
- **☀ Morning digest**: from 9:00 each day, everyone with notifications gets one push with their open tasks, how
  many to acknowledge, scheduled today and overdue.
- **# Department channels**: every department has its own chat (in Chats) with everyone in it; people join and leave
  as their departments change. Admins are in every department, so in every channel.
- Reminders and the digest run from the phones' regular refresh (at most once a minute, whenever anyone has the app
  open). For exact times even when nobody has it open, add a time trigger once in the Apps Script editor:
  **Triggers → Add trigger → `cronTick` → Time-driven → Every 5 minutes**.

## Admins and settings

- Admins are automatically in **all departments** (tasks, channels, pushes); Admin → Employees shows no department
  boxes for them.
- Admin → Employees: changes to a person (role, departments, cuttings) show **Save changes / Cancel** and are only
  stored on Save. Deactivate, Disconnect and Turn off ask for confirmation first.
- Saving does not redraw or reload the screen; refreshing the day already shown happens quietly.
- Long screens load in parts: older Whiteboard posts and chat messages load by themselves as you scroll, and
  off-screen posts are drawn only when scrolled to.

## Tags on the Whiteboard

Tagging someone with `@` makes their task when the post is sent, with no extra step. A tag counts whether it is
picked from the list or typed by hand (`@Full Name`, `@Department`, or `@FirstName` when only one person has that
first name). The **✅ Make task** button only shows on posts that made no task.
