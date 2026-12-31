// The page on Cloudflare is the one that the phones get: production/index.html, made from production-app/Index.html by production-app/build-page.mjs.
// It finds its server by itself and says so as long as this is only a test copy.   node apps/production/build-page.mjs   →  apps/production/public/index.html
import { execFileSync } from 'node:child_process';
import { copyFileSync, mkdirSync } from 'node:fs';
const at = f => new URL(f, import.meta.url).pathname;
execFileSync('node', [at('../../../production-app/build-page.mjs'), 'check'], { stdio: 'inherit' });
mkdirSync(at('public'), { recursive: true }); copyFileSync(at('../../shared/_headers'), at('public/_headers')); copyFileSync(at('../../../production/index.html'), at('public/index.html')); console.log('apps/production/public/index.html written');
