const APP = {
    server: 'https://example.travalate.workers.dev', // used by GitHub Pages copies and the Android app
    files: {}, uploads: {},       // calls that fetch or carry files (see apps/travalbook/page-app.js)
    keep: {}, store: {}, onPhone: [], changes: {}, edited: [], editing: '', // lists that open at once, and what changes them
    patch: () => null, prefetch: null, start: '', stop: /Maintenance Mode On/, started: () => {},
  };
