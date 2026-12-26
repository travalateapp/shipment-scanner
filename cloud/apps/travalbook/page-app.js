const APP = {
    server: 'https://travalbook.travalate.workers.dev', // used by the iPhone page and the Android app
    // Which calls fetch a file, and which ones carry files.
    files: { chatFile: a => ({ msg: a[1], i: a[2] || 0 }), taskPhoto: a => ({ task: a[1], at: a[2], i: a[3] || 0 }) },
    uploads: {
      chatSend: async (a, up) => (a[2] && (a[2].att || []).length ? [a[0], a[1], Object.assign({}, a[2], { att: await up(a[2].att) })] : a),
      taskAction: async (a, up) => (a[3] && (a[3].photos || []).length ? [a[0], a[1], a[2], Object.assign({}, a[3], { photos: await up(a[3].photos) })] : a),
    },
    // Lists that open at once with the last answer. Only for calls whose handler may run twice.
    keep: { listEmployees: 'people', listAllDepartmentsForAdmin: 'people', taskBoard: 'tasks', getTasksForDate: 'tasks', getTaskCountsForMonth: 'tasks' },
    store: { dailySummary: 'tasks' }, // only remembered, see page-extra.js
    onPhone: ['tasks', 'start'],
    changes: { addEmployee: 'people', updateEmployee: 'people', createDepartment: 'people', renameDepartment: 'people', logout: 'people',
      taskAction: 'tasks', saveTask: 'tasks', deleteTask: 'tasks', reorderTasks: 'tasks', createTask: 'tasks', saveMyLists: 'lists', chatSend: 'tasks', chatEdit: 'tasks', chatMakeTask: 'tasks' },
    edited: ['people'], editing: '#adminBody',
    /** The same change in the kept lists as on the screen (saved = the server's answer, when it is there). */
    patch: (fn, args, saved) => {
      if (fn === 'deleteTask') return list => list.filter(t => t.id !== args[1]);
      if (fn === 'reorderTasks') return list => list.map(t => (args[1].includes(t.id) ? Object.assign(t, { sortOrder: args[1].indexOf(t.id) + 1 }) : t));
      const now = fn === 'saveTask' ? saved || args[1] : null; // taskAction: page-extra.js does it
      return now && now.id ? list => list.map(t => (t.id === now.id ? (saved ? copy(saved) : Object.assign(t, copy(now))) : t)) : null;
    },
    prefetch: (fn, args, r) => {
      const ym = (d, n) => { const x = new Date(d.getFullYear(), d.getMonth() + n, 1); return x.getFullYear() + '-' + String(x.getMonth() + 1).padStart(2, '0'); };
      if (fn === 'getTaskCountsForMonth') { const d = new Date(args[1] + '-01T00:00:00'); return [-1, 1].map(n => [fn, [args[0], ym(d, n), args[2]]]); }
      const t = fn === 'appStart' ? args[0] : fn === 'login' && r ? r.token : '';
      if (!t || !r || !r.employee) return null;
      own(t);
      return [['taskBoard', [t]], ['getTaskCountsForMonth', [t, ym(new Date(), 0), null]]].concat(r.employee.role === 'admin' ? [['listAllDepartmentsForAdmin', [t]], ['listEmployees', [t]]] : []);
    },
    // The app opens at once with the last known login; started() gets the server's answer a moment later.
    start: 'appStart', stop: /Maintenance Mode On/,
    started: (t, was, r) => { if (token === t) appStarted(was, r); },
  };