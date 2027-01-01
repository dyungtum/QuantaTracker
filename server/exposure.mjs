// Reads one tournament from Exposure Events with the director's own keys, and sends its final scores back. Shared by the hosted server and the worker.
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
  // Names the part that went wrong and the shape of the answer, never what was in it.
  const odd=(part,response,value)=>{
    const shape=Array.isArray(value)?'a list':value&&typeof value==='object'?Object.entries(value).slice(0,6).map(([name,item])=>`${text(name)}: ${item===null?'empty':Array.isArray(item)?'list':typeof item}`).join(', ')||'nothing in it':
      String(response?.headers.get('content-type')||'no type').split(';')[0];
    return Object.assign(refuse(`Exposure Events sent something we can’t read yet. Upload the schedule file for now. (Details: ${[part,response?.status,shape].filter(Boolean).join(', ')})`,502),{odd:true});
  };
  // Sends one change. Exposure only changes the fields it's given, and answers with nothing in it.
  const put=(resource,body)=>get(resource,{},body);
  async function get(resource,query,body=null){
    const path='/api/v1/'+resource,timestamp=now().toISOString();
    if(++calls>limit)throw refuse('This tournament is too big to bring in all at once. Use a spreadsheet instead.',413);
    // Exposure signs the key, method, time and path, all in capitals.
    const signature=await createHmac(secret.trim(),`${key.trim()}&${body?'PUT':'GET'}&${timestamp}&${path}`.toUpperCase());
    let response;
    try{
      response=await send(`${host}${path}${body?'':`?${new URLSearchParams(query)}`}`,{...body?{method:'PUT',body:JSON.stringify(body)}:{},redirect:'manual',signal:AbortSignal.timeout(15000),
        // Say who is calling. A site's firewall can turn away a request with no name, and a worker doesn't add one.
        headers:{'User-Agent':'QuantaTracker/1.0 (+https://quantatracker.com)',Accept:'application/json','Content-Type':'application/json',Timestamp:timestamp,Authentication:`${key.trim()}.${signature}`}});
    }catch{throw refuse('Can’t reach Exposure Events right now. Try again in a minute.',502)}
    if(response.status===429)throw refuse('Exposure Events is asking us to slow down. Try again in a minute.',429);
    const raw=await response.text().catch(()=>''),value=(()=>{try{return JSON.parse(raw)}catch{return null}})(),fault=(value?.Errors||value?.errors)?.[0];
    // Exposure says why in the answer. Pass its own words on, because a refused account and a mistyped key need different fixes.
    if(fault||[401,403].includes(response.status)){
      const code=Number(fault?.Code??fault?.code),said=text(fault?.Message??fault?.message).trim();
      // No reason in Exposure's own format means something in front of it answered. Name it, so it can be fixed.
      if(!fault&&response.status===403){
        const note=text(value?.Message||value?.message||raw.match(/<title>([^<]*)/i)?.[1]||(/</.test(raw)?'':raw)).trim().slice(0,90);
        const clue=[403,response.headers.get('server'),response.headers.get('cf-mitigated'),note].filter(Boolean).join(', ');
        throw refuse(`Exposure Events blocked our connection, so your keys may be fine. Upload the schedule file for now. (Details: ${clue})`,502);
      }
      // Something about this one record, not the keys.
      if([1,2,3,7,8,9,11,14].includes(code)&&(body||resource==='games'&&query.id)&&response.status!==401)throw Object.assign(refuse(`Exposure Events didn’t take this score.${said?` It said: “${said}”`:''}`,502),{one:true});
      const why=code===6||code===10?'This Exposure Events account isn’t allowed to use its keys yet. Ask Exposure Events to turn on API access.':
        code===12?'Exposure Events’ connection is down right now. Try again later.':code===1?'Exposure Events couldn’t find that tournament.':'Exposure Events didn’t accept those keys. Copy both again from your dashboard, under API.';
      throw refuse(said?`${why} It said: “${said}”`:why,400);
    }
    if(body&&response.ok)return value;
    if(!response.ok||!value||typeof value!=='object')throw response.status===404?refuse('Exposure Events couldn’t find that tournament.',502):odd(resource,response,value);
    return value;
  }
  async function all(resource,name,query){
    const results=[];
    for(let page=1;;page++){
      const value=await get(resource,{...query,page,pagesize:50}),list=value[name];
      // An empty list can come back as nothing at all.
      const found=Array.isArray(list)?list:list?.Results??[];
      if(!Array.isArray(found)||!(name in value)&&Object.keys(value).length)throw odd(resource,null,list&&typeof list==='object'?list:value);
      results.push(...found.filter(Boolean));
      if(!found.length||results.length>=(list.Total??0))return results;
    }
  }
  // Final scores only. Each game is read first, so a score someone else entered in Exposure is never replaced, and so the
  // points go to the right team even if home and away are the other way around there.
  async function sendScores(event,games){
    const count=value=>Number.isSafeInteger(value)&&value>=0&&value<1000,id=value=>Number.isSafeInteger(value)&&value>0;
    if(!id(event)||!Array.isArray(games)||!games.length||games.length>5||!games.every(g=>g&&[g.id,g.home,g.away].every(id)&&[g.hs,g.as].every(count)&&g.hs+g.as>0&&Array.isArray(g.was)))throw refuse('Choose a game with a final score.',400);
    const one=async game=>{
      const answer=await get('games',{id:game.id}),found=answer.Game||(answer.Games?.Results||[]).find(item=>item?.Id===game.id)||(answer.Id===game.id?answer:null);
      if(!found)throw odd('game',null,answer);
      const event_=found.Division?.Event?.Id,sides=[found.HomeTeam?.TeamId,found.AwayTeam?.TeamId],turned=sides[0]===game.away&&sides[1]===game.home;
      if(event_&&event_!==event||!turned&&!(sides[0]===game.home&&sides[1]===game.away))return {id:game.id,error:'The teams in this game are different in Exposure Events.'};
      const [home,away]=turned?[game.as,game.hs]:[game.hs,game.as],there=[found.HomeTeam.Score,found.AwayTeam.Score].map(score=>typeof score==='number'?score:0);
      const theirs=there[0]+there[1]>0?(turned?[there[1],there[0]]:there).join('-'):'';
      if(theirs===`${game.hs}-${game.as}`)return {id:game.id,done:true};
      if(theirs&&!game.was.includes(theirs))return {id:game.id,theirs};
      await put('games',{Id:game.id,HomeScore:home,AwayScore:away});
      return {id:game.id,done:true};
    };
    // One game with a problem doesn't hold up the others. A problem with the keys stops them all.
    return Promise.all(games.map(game=>one(game).catch(error=>{if(error.one||error.odd)return {id:game.id,error:error.message};throw error})));
  }
  if(action==='events'){
    const events=await all('events','Events',{});
    return {events:events.filter(e=>!e.Archive).map(e=>({id:e.Id,name:text(e.Name),start:text(e.StartDate),end:text(e.EndDate),city:text(e.Address?.City)}))};
  }
  if(action==='scores')return {scores:await sendScores(event,input.games)};
  if(action!=='event'||!Number.isSafeInteger(event)||event<1)throw refuse('Choose a tournament.',400);
  // A tournament that isn't public yet can be missing on its own but still be in the director's list.
  const detail=(await get('events',{id:event}).catch(error=>{if(error.odd)return null;throw error}))?.Event||(await all('events','Events',{})).find(item=>item.Id===event);
  if(!detail)throw refuse('Exposure Events couldn’t find that tournament.',404);
  // The games already name both teams, so a problem with rosters or pools never stops an import.
  const optional=error=>{if(error.odd)return null;throw error};
  const teams=await all('teams','Teams',{eventid:event,includes:'Players,Pools'}).catch(optional)||await all('teams','Teams',{eventid:event}).catch(optional)||[];
  const games=await all('games','Games',{eventid:event});
  // The order Exposure gives each pool, with the director's own tiebreakers already applied. Without it we ask for the rule instead.
  const order=async query=>{const value=await get('standings',query).catch(()=>null);return Array.isArray(value?.Groups)?value.Groups.flatMap(group=>group?.List||[]).flatMap(pool=>pool?.Participants||[]).filter(Boolean):[]};
  let standings=await order({eventid:event});
  if(!standings.length){
    const divisions=[...new Set(games.map(g=>g.Division?.Id).filter(Boolean))];
    if(divisions.length<=12)standings=(await Promise.all(divisions.map(id=>order({eventid:event,divisionid:id})))).flat();
  }
  const side=t=>t?{id:t.TeamId||null,name:text(t.Name),pool:text(t.Pool),score:typeof t.Score==='number'?t.Score:null}:null;
  return {
    // Exposure keeps the games back until the schedule is published. Null means it didn't say.
    published:typeof detail.Settings?.ShowSchedule==='boolean'?detail.Settings.ShowSchedule:null,
    event:{id:detail.Id,name:text(detail.Name),city:text(detail.Address?.City),start:text(detail.StartDate)},
    teams:teams.map(t=>({id:t.Id,name:text(t.Name),divisionId:t.Division?.Id??null,division:text(t.Division?.Name),pool:text(t.Pools?.[0]?.Pool?.Name),
      players:(t.Players||[]).slice(0,60).map(p=>({id:p.PlayerId??p.Id??null,number:text(p.Number),name:text([p.FirstName,p.LastName].filter(Boolean).join(' '))}))})),
    games:games.map(g=>({id:g.Id,date:text(g.Date),time:text(g.Time),divisionId:g.Division?.Id??null,division:text(g.Division?.Name),
      venue:text(g.VenueCourt?.Venue?.Name),court:text(g.VenueCourt?.Court?.Name),bracket:text(g.BracketName),home:side(g.HomeTeam),away:side(g.AwayTeam)})),
    standings:standings.map(p=>({ids:[p.ParticipantId,p.Id].filter(Boolean),name:text(p.Name),place:text(p.Place)})),
  };
}
