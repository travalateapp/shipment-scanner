import { ADMIN } from './engine.js';
export default {
  parts: [
    { id: 'book', name: 'Book', what: 'All entries and balances', lv: 'v', hv: '#tabs>[data-t=book] #fab', acts: [['add', 'Add Cash In and Cash Out', "#fab"], ['change', 'Edit and delete entries directly']] },
    { id: 'reports', name: 'Report', what: 'Month report, PDF and sharing', lv: 'v', hv: '#tabs>[data-t=reports]' },
    { id: 'requests', name: 'Requests', what: 'Ask for a correction and see the answers', lv: 'v', hv: '#tabs>[data-t=requests] openDeleteRequest', acts: [['approve', 'Approve requests of others']] },
  ],
  note: 'The business name and the people of the Cash Book stay with the owner.',
  need: {
    maintStatus: '', maintImage: '', getBootstrap: '', setupOwner: '', login: '', logout: '', resume: '', changeMyPin: '', getBook: 'book.v|reports.v', saveEntry: a => (a[1] && a[1].id ? 'book.change' : 'book.add'), deleteEntry: 'book.change', uploadAttachment: 'book.add|book.change|requests.v',
    createEditRequest: 'requests.v', listEditRequests: 'requests.v', reviewEditRequest: 'requests.approve', listUsers: ADMIN, saveUser: ADMIN, saveBusinessName: ADMIN, '/upload': 'book.add|book.change|requests.v', '/file': 'book.v|reports.v|requests.v',
  },
  soft: { getBook: { from: '', to: '', opening: 0, openingCash: 0, openingBank: 0, entries: [], parties: [], pendingRequests: 0, modes: ['Bank', 'Cash', 'Bank + Cash'] } },
  from: n => (n.role === 'OWNER' ? { full: true } : { book: 1, 'book.add': 1, reports: 1, requests: 1 }),
  to: () => ({ role: 'STAFF', perms: [] }), full: { role: 'OWNER', perms: [] }, change: { saveUser: a => [a[1] && a[1].id, a[1] && (a[1].role === 'OWNER' ? 'OWNER' : 'STAFF')] },
};
