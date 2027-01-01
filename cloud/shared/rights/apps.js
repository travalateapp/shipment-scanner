// Every app of which the permissions are set in Portals. The Purchase Orders app is not here: it has one PIN and no names, so it is only open or not.
import attendance from './attendance.js'; import cashbook from './cashbook.js'; import control from './control.js'; import inventory from './inventory.js'; import planner from './planner.js'; import production from './production.js'; import shipment from './shipment.js'; import travalbook from './travalbook.js';
export default { travalbook, inventory, shipment, planner, production, attendance, cashbook, control };
