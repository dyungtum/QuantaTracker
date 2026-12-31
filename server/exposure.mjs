// Reads one tournament from Exposure Events with the director's own keys. Shared by the hosted server and the worker.
// The keys are used for this request and never stored or logged. Players come with birthdays, addresses and phone
// numbers, so only names and jersey numbers are passed on.
import {createHmac} from './hmac.mjs';

const host='https://basketball.exposureevents.com',limit=40;
export const connectPath='/connect/exposure';
const refuse=(message,status)=>Object.assign(Error(message),{status});
const text=value=>value==null?'':String(value).slice(0,200);

export async function exposure(input,{send=fetch,now=()=>new Date()}={}){
  const {key,secret,action,event}=input||{};
  if(![key,secret].every(value=>typeof value==='string'&&/^[\x21-\x7e]{4,300}$/.test(value.trim())))throw refuse('Paste both keys from your Exposure Events dashboard.',400);
  let calls=0;
  async function get(resource,query){
    const path='/api/v1/'+resource,timestamp=now().toISOString();
    if(++calls>limit)throw refuse('This tournament is too big to bring in all at once. Use a spreadsheet instead.',413);
    // Exposure signs the key, method, time and path, all in capitals.
    const signature=await createHmac(secret.trim(),`${key.trim()}&GET&${timestamp}&${path}`.toUpperCase());
    let response;
    try{
      response=await send(`${host}${path}?${new URLSearchParams(query)}`,{redirect:'manual',signal:AbortSignal.timeout(15000),
        headers:{Accept:'application/json','Content-Type':'application/json',Timestamp:timestamp,Authentication:`${key.trim()}.${signature}`}});
    }catch{throw refuse('Can’t reach Exposure Events right now. Try again in a minute.',502)}
    if(response.status===429)throw refuse('Exposure Events is asking us to slow down. Try again in a minute.',429);
    const value=await response.json().catch(()=>null),fault=(value?.Errors||value?.errors)?.[0];
    // Exposure says why in the answer. Pass its own words on, because a refused account and a mistyped key need different fixes.
    if(fault||[401,403].includes(response.status)){
      const code=Number(fault?.Code??fault?.code),said=text(fault?.Message??fault?.message).trim();
      if(!fault&&response.status===403)throw refuse('Exposure Events turned us away before checking the keys. Upload the schedule file instead.',502);
      const why=code===6||code===10?'This Exposure Events account isn’t allowed to use its keys yet. Ask Exposure Events to turn on API access.':
        code===12?'Exposure Events’ connection is down right now. Try again later.':code===1?'Exposure Events couldn’t find that tournament.':'Exposure Events didn’t accept those keys. Copy both again from your dashboard, under API.';
      throw refuse(said?`${why} It said: “${said}”`:why,400);
    }
    if(!response.ok||!value)throw refuse(response.status===404?'Exposure Events couldn’t find that tournament.':'Exposure Events sent something unexpected. Try again, or use a spreadsheet.',502);
    return value;
  }
  async function all(resource,name,query){
    const results=[];
    for(let page=1;;page++){
      const list=(await get(resource,{...query,page,pagesize:50}))[name];
      if(!Array.isArray(list?.Results))throw refuse('Exposure Events sent something unexpected. Try again, or use a spreadsheet.',502);
      results.push(...list.Results);
      if(!list.Results.length||results.length>=(list.Total??0))return results;
    }
  }
  if(action==='events'){
    const events=await all('events','Events',{});
    return {events:events.filter(e=>!e.Archive).map(e=>({id:e.Id,name:text(e.Name),start:text(e.StartDate),end:text(e.EndDate),city:text(e.Address?.City)}))};
  }
  if(action!=='event'||!Number.isSafeInteger(event)||event<1)throw refuse('Choose a tournament.',400);
  const detail=(await get('events',{id:event})).Event;
  if(!detail)throw refuse('Exposure Events couldn’t find that tournament.',404);
  const teams=await all('teams','Teams',{eventid:event,includes:'Players,Pools'});
  const games=await all('games','Games',{eventid:event});
  const side=t=>t?{id:t.TeamId||null,name:text(t.Name),pool:text(t.Pool),score:typeof t.Score==='number'?t.Score:null}:null;
  return {
    event:{id:detail.Id,name:text(detail.Name),city:text(detail.Address?.City),start:text(detail.StartDate)},
    teams:teams.map(t=>({id:t.Id,name:text(t.Name),divisionId:t.Division?.Id??null,division:text(t.Division?.Name),pool:text(t.Pools?.[0]?.Pool?.Name),
      players:(t.Players||[]).slice(0,60).map(p=>({id:p.PlayerId??p.Id??null,number:text(p.Number),name:text([p.FirstName,p.LastName].filter(Boolean).join(' '))}))})),
    games:games.map(g=>({id:g.Id,date:text(g.Date),time:text(g.Time),divisionId:g.Division?.Id??null,division:text(g.Division?.Name),
      venue:text(g.VenueCourt?.Venue?.Name),court:text(g.VenueCourt?.Court?.Name),bracket:text(g.BracketName),home:side(g.HomeTeam),away:side(g.AwayTeam)})),
  };
}
