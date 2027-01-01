// A director connects a tournament to Exposure Events once. Their keys are kept in a table only this server can read,
// and every check proves first that the person asking owns the tournament. Keys are never sent back or logged.
import {exposure} from './exposure.mjs';

const refuse=(message,status)=>Object.assign(Error(message),{status});
const tournamentId=/^[A-Za-z0-9_-]{1,64}$/;
// Several devices can have the same tournament open. One of them asks Exposure, and the rest get it from our database.
export const pause=45e3;

// `asPerson(token)` is the database as the signed-in person. `asServer()` can read the keys.
export function exposureLink({asPerson,asServer,connect=exposure,now=()=>Date.now()}){
  const done=async query=>{const {data,error,status}=await query;if(error)throw status===401?refuse('You’ve been signed out. Sign in again to continue.',401):refuse('Can’t reach your tournament right now. Try again in a minute.',502);return data};
  async function owned(token,tournament){
    if(!token)throw refuse('Sign in to continue.',401);
    if(!tournamentId.test(tournament||''))throw refuse('Choose a tournament.',400);
    const rows=await done((await asPerson(token)).from('tournaments').select('id').eq('id',tournament).is('deleted_at',null));
    if(rows.length!==1)throw refuse('This tournament isn’t in your account.',403);
  }
  return async function link({action,tournament,event,key,secret,games}={},token=''){
    await owned(token,tournament);
    const links=(await asServer()).from('exposure_links');
    if(action==='keep'){
      if(!Number.isSafeInteger(event)||event<1)throw refuse('Choose a tournament.',400);
      // Only keep keys that open this tournament.
      const result=await connect({key,secret,action:'event',event});
      await done(links.upsert({tournament_id:tournament,event_id:event,api_key:key.trim(),secret:secret.trim(),checked_at:new Date(now()).toISOString()},{onConflict:'tournament_id'}).select('tournament_id'));
      return {kept:true,result};
    }
    if(action==='forget'){await done(links.delete().eq('tournament_id',tournament).select('tournament_id'));return {kept:false}}
    if(action==='scores'){
      const [saved]=await done(links.select('event_id,api_key,secret').eq('tournament_id',tournament));
      return saved?connect({key:saved.api_key,secret:saved.secret,action:'scores',event:Number(saved.event_id),games}):{missing:true};
    }
    if(action!=='check')throw refuse('Choose a tournament.',400);
    const [claimed]=await done(links.update({checked_at:new Date(now()).toISOString()}).eq('tournament_id',tournament).lt('checked_at',new Date(now()-pause).toISOString()).select('event_id,api_key,secret'));
    if(claimed)return {result:await connect({key:claimed.api_key,secret:claimed.secret,action:'event',event:Number(claimed.event_id)})};
    const again=await done((await asServer()).from('exposure_links').select('tournament_id').eq('tournament_id',tournament));
    return again.length?{wait:true}:{missing:true};
  };
}

// The real thing, on AWS. Loaded only when it's first needed.
export function awsLink(){
  const url=process.env.AMPLIFY_BACKEND_URL,publishable=process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY;
  let server;
  const sdk=()=>import('@aws-amplifygen3/backend-client-js');
  return exposureLink({
    asPerson:async token=>(await sdk()).createClient(url,publishable,{webTokenProvider:()=>token}),
    asServer:async()=>server??=(await sdk()).createClient(url,{awsCredentialsProvider:(await import('@aws-sdk/credential-providers')).fromNodeProviderChain()}),
  });
}
