const APP = {
    server: 'https://cashbook.travalate.workers.dev', // used by the Android app
    files: { getAttachment: a => ({ id: a[1] }) },
    uploads: { uploadAttachment: async (a, up) => { const [f] = await up([Object.assign({}, a[1], { mime: a[1].mimeType })]); return [a[0], f]; } },
    // The page keeps its own last book and its own save queue, so nothing is kept here.
    keep: {}, store: {}, onPhone: [], changes: { saveEntry: 'book', createEditRequest: 'book', reviewEditRequest: 'book', deleteEntry: 'book' }, edited: [], editing: '',
    patch: () => null, prefetch: null, start: '', stop: /Maintenance Mode On/, started: () => {},
  };
  // The Cash Book page calls a file's type "mimeType".
  const plain = download; download = async (...a) => { const r = await plain(...a); r.mimeType = r.mime; return r; };
