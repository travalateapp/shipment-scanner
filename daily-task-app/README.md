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
