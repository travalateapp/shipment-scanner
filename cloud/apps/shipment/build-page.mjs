// The page on Cloudflare is the one that the phones get: shipment/index.html, made from shipment-app/Index.html by shipment-app/build-page.mjs.
// It finds its server by itself and says so as long as this is only a test copy.   node apps/shipment/build-page.mjs   →  apps/shipment/public/index.html
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
const at = f => new URL(f, import.meta.url).pathname;
execFileSync('node', [at('../../../shipment-app/build-page.mjs'), 'check'], { stdio: 'inherit' });
mkdirSync(at('public'), { recursive: true }); copyFileSync(at('../../shared/_headers'), at('public/_headers')); copyFileSync(at('../../../shipment/index.html'), at('public/index.html')); console.log('apps/shipment/public/index.html written');
