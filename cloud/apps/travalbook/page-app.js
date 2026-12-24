const APP = {
    server: 'https://travalbook.YOUR-ACCOUNT.workers.dev', // used by the iPhone page and the Android app
    // Which calls fetch a file, and which ones carry files.
    files: { chatFile: a => ({ msg: a[1], i: a[2] || 0 }), taskPhoto: a => ({ task: a[1], at: a[2], i: a[3] || 0 }) },
    uploads: {
      chatSend: async (a, up) => (a[2] && (a[2].att || []).length ? [a[0], a[1], Object.assign({}, a[2], { att: await up(a[2].att) })] : a),
      taskAction: async (a, up) => (a[3] && (a[3].photos || []).length ? [a[0], a[1], a[2], Object.assign({}, a[3], { photos: await up(a[3].photos) })] : a),
    },
    // Admin → Departments and Employees open at once with the last list. Any of these changes throws that list away.
    keep: ['listEmployees', 'listAllDepartmentsForAdmin'],
    changes: ['addEmployee', 'updateEmployee', 'createDepartment', 'renameDepartment', 'logout'],
    editing: '#adminBody',
    // An admin's phone already loads both lists just after opening the app.
    prefetch: (fn, args, r) => {
      const t = fn === 'appStart' ? args[0] : fn === 'login' && r ? r.token : '';
      return t && r && r.employee && r.employee.role === 'admin' ? [['listAllDepartmentsForAdmin', [t]], ['listEmployees', [t]]] : null;
    },
  };
