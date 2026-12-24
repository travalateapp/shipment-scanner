// A stand-in for clasp: remembers what is uploaded. A deployment runs the files uploaded last. projects: { id: { 'Code.js': text } }
import { chmodSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
export function fakeClasp(dir, projects) {
  mkdirSync(join(dir, 'bin')); const state = join(dir, 'clasp.json'); writeFileSync(state, JSON.stringify({ scripts: [], projects, deps: {}, v: 0, fail: '' }));
writeFileSync(join(dir, 'bin', 'clasp'), `#!/usr/bin/env node
const fs=require('fs'),p=require('path'),F=${JSON.stringify(state)},s=JSON.parse(fs.readFileSync(F)),a=process.argv.slice(3),out=x=>console.log(JSON.stringify(x,null,2)),proj=()=>JSON.parse(fs.readFileSync('.clasp.json'));
const at=n=>a[a.indexOf(n)+1];
if(s.fail&&a.join(' ').includes(s.fail)){console.error('Something went wrong');process.exit(1)}
if(a[0]==='list-scripts')out(s.scripts);
if(a[0]==='create-script'){const id='M'.repeat(40);s.scripts.push({id,name:at('--title')});out({scriptId:id})}
if(a[0]==='clone'){for(const[f,t]of Object.entries(s.projects[a[1]]))fs.writeFileSync(f,t);fs.writeFileSync('.clasp.json',JSON.stringify({scriptId:a[1],rootDir:'.'}));out({scriptId:a[1],files:[]})}
if(a[0]==='push'){const c=proj(),r=p.join('.',c.rootDir);s.projects[c.scriptId]=Object.fromEntries(fs.readdirSync(r).filter(f=>/\\.(gs|js|html|json)$/.test(f)&&f!=='.clasp.json').map(f=>[f,fs.readFileSync(p.join(r,f),'utf8')]));out([])}
if(a[0]==='list-deployments')out(s.deps[proj().scriptId]||[]);
if(a[0]==='create-deployment'){const c=proj().scriptId,id=a.includes('--deploymentId')?at('--deploymentId'):'N'.repeat(50),l=s.deps[c]=s.deps[c]||[];s.v++;const d=l.find(x=>x.deploymentId===id);d?d.versionNumber=s.v:l.push({deploymentId:id,versionNumber:s.v});out({deploymentId:id,versionNumber:s.v})}
fs.writeFileSync(F,JSON.stringify(s));
`); chmodSync(join(dir, 'bin', 'clasp'), 0o755);
  return { get: () => JSON.parse(readFileSync(state)), bin: join(dir, 'bin') };
}
