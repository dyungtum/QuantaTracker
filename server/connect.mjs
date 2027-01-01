// The server half of the AWS site. The build sends /connect/* here and serves everything else as plain files.
// It reads a director's schedule from Exposure Events. Keys are kept only for a director who is signed in
// (server/exposure-link.mjs), and are never logged.
import {createServer} from 'node:http';
import {connectPath,exposure} from './exposure.mjs';
import {awsLink} from './exposure-link.mjs';

const linkPath='/connect/link';

const most=2000;
async function read(req){
  const parts=[];let size=0;
  for await(const part of req){size+=part.length;if(size>most)throw Object.assign(Error('Check both keys and try again.'),{status:400});parts.push(part)}
  return Buffer.concat(parts).toString();
}
// The page's own address, as the visitor's browser sees it. AWS passes it on in x-forwarded-host.
const host=req=>String(req.headers['x-forwarded-host']||req.headers.host||'').split(',')[0].trim();
const sameSite=req=>{try{return new URL(req.headers.origin).host===host(req)}catch{return false}};

export const makeServer=(connect=exposure,link=awsLink())=>createServer(async(req,res)=>{
  const send=(value,status=200)=>{res.writeHead(status,{'Content-Type':'application/json','Cache-Control':'private, no-store','X-Content-Type-Options':'nosniff'});res.end(JSON.stringify(value))};
  try{
    const path=new URL(req.url,'http://site').pathname;
    if(![connectPath,linkPath].includes(path))return send({error:'Not found'},404);
    if(req.method!=='POST'||!String(req.headers['content-type']).startsWith('application/json')||!sameSite(req))return send({error:'Open QuantaTracker directly.'},403);
    const input=JSON.parse(await read(req));
    send(await(path===linkPath?link(input,/^Bearer (\S{20,4000})$/.exec(req.headers.authorization||'')?.[1]):connect({...input,action:input?.action==='scores'?'':input?.action})));
  }catch(error){
    // Name the kind of problem for our own logs, never what was sent.
    if(!error.status)console.error('connect',error.name);
    send({error:error.status?error.message:'Check both keys and try again.'},error.status||400);
  }
});
if(process.env.PORT&&process.env.HOST)makeServer().listen(process.env.PORT,process.env.HOST);
