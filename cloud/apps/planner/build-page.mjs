// The page on Cloudflare is the one that the phones get: planner/index.html, made from blinkit-planner-app/Index.html by blinkit-planner-app/build-page.mjs.
// It finds its server by itself and says so as long as this is only a test copy.   node apps/planner/build-page.mjs   →  apps/planner/public/index.html
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
const at = f => new URL(f, import.meta.url).pathname;
execFileSync('node', [at('../../../blinkit-planner-app/build-page.mjs'), 'check'], { stdio: 'inherit' });
mkdirSync(at('public'), { recursive: true }); copyFileSync(at('../../shared/_headers'), at('public/_headers')); copyFileSync(at('../../../planner/index.html'), at('public/index.html')); console.log('apps/planner/public/index.html written');
