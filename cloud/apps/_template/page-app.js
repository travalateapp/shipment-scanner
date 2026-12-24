const APP = {
    server: 'https://example.YOUR-ACCOUNT.workers.dev', // used by GitHub Pages copies and the Android app
    files: {}, uploads: {},       // calls that fetch or carry files (see apps/travalbook/page-app.js)
    keep: [], changes: [],        // lists that open at once, and the changes that throw them away
    editing: '', prefetch: null,
  };
