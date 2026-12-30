// Package only the browser app. The court unit and Cloudflare builds stay independent.
import {cpSync,readFileSync,writeFileSync,mkdirSync,rmSync} from 'node:fs';
import {build} from 'esbuild';
const define={};
for(const key of ['AMPLIFY_BACKEND_URL','AMPLIFY_BACKEND_PUBLISHABLE_KEY']){
  if(!process.env[key])throw Error('Missing '+key);
  define['process.env.'+key]=JSON.stringify(process.env[key]);
}
rmSync('site',{recursive:true,force:true});mkdirSync('site');
for(const p of ['assets','data','src','index.html','sw.js'])cpSync(p,'site/'+p,{recursive:true});
// Quick Play uses the same connection as the rest of the site, so cloud.js stays a file of its own.
const bundle={bundle:true,minify:true,platform:'browser',format:'esm',define};
await build({...bundle,entryPoints:['aws/cloud.js'],outfile:'site/src/cloud.js'});
await build({...bundle,entryPoints:['aws/player.js'],outfile:'site/src/player-profile.js',external:['./play.js','./cloud.js']});
function edit(path,changes){
  let src=readFileSync('site/'+path,'utf8');
  for(const [pattern,value] of changes){
    if(!src.match(pattern))throw Error('Review source change in '+path+' at '+pattern);
    src=src.replace(pattern,()=>value);
  }
  writeFileSync('site/'+path,src);
}
edit('src/quick-play.js',[
  [/import \{hasInvitation,.*?from '.\/player-profile.js';/,"import {ready as playerReady,enter as enterAccount,leave as leaveAccount,rename as renamePlayer,linkedProfile,profileStore} from './player-profile.js';"],
  [/    if\(!store.cloud\)\{[\s\S]*?    const dialog=sheet\('Player profile',`<form/,"    if(!store?.cloud){enterAccount();return}\n    const dialog=sheet('Player profile',`<form"],
  [/Scores and 3D replays sync across linked devices. Camera video stays on the court unit./,"Your Quick Play games sync when you sign in on another device. Games played as a guest stay on that device."],
  [/<button class="btn" data-link>[\s\S]*?<button class="ghost" data-out>/,'<button class="ghost" data-out>'],
  [/profileName=\(await profileCall\('rename'.*?\)\).name/,"profileName=await renamePlayer(event.target.elements.name.value)"],
  [/    dialog.querySelector\('\[data-link\]'\)[\s\S]*?  async function list\(\)/,"    dialog.querySelector('[data-out]').onclick=()=>attempt(leaveAccount);\n  }\n  async function list()"],
  [/      if\(!hosted&&hasInvitation\(\)\)\{[\s\S]*?      const next=hosted/,"      await playerReady;\n      const next=hosted"],
  [/if\(store.cloud&&e.status===401\).*?return\}/,"if(store.cloud&&e.status===401){toast('Sign in again to open your games.');return}"]
]);
const sw='site/sw.js';
const original=readFileSync(sw,'utf8');
const tagged=original.replace(/(const cacheName = .+?cachePrefix\})([0-9]+)(`;)/, '$1aws-$2$3');
if(original===tagged)throw Error('Review service worker cache version');
writeFileSync(sw,tagged);
