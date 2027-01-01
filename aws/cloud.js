// The one connection to the AWS backend. Quick Play and the rest of the site share it, because the sign-in page hands
// back a code that works once.
import {createClient} from '@aws-amplifygen3/backend-client-js';
export const db=createClient(process.env.AMPLIFY_BACKEND_URL,process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY);
export const available=true;
let current=null;
export const user=()=>current;
// True when AWS didn't answer, which is not the same as being signed out.
let silent=false;
export const unreachable=()=>silent;
export const ready=db.auth.getSession().then(({data,error})=>{current=data?.session?.user??null;silent=Boolean(error)}).catch(()=>{silent=true});
// `path` is a page on this site to come back to.
export const signInUrl=path=>db.auth.hostedSignInUrl({redirectUri:new URL(path,location.origin).href});
export async function signOut(path='/'){
  const {error}=await db.auth.signOut();
  if(error)throw Error('Could not sign out. Please try again.');
  localStorage.setItem('quanta-logout',String(Date.now()));
  location.replace(path);
}
window.addEventListener('storage',event=>{if(event.key==='quanta-logout')location.reload()});
export async function checked(query,problem='Can’t reach your account. Check your connection and try again.'){
  const {data,error,status}=await query;
  if(error)throw Object.assign(Error(status===401?'You’ve been signed out. Sign in again to continue.':problem),{status,code:error.code});
  return data;
}

const accounts=()=>db.from('accounts');
export async function loadAccount(){
  const row=await checked(accounts().select('kind,display_name').maybeSingle());
  return row&&{kind:row.kind,name:row.display_name};
}
export async function saveAccount({kind,name}){
  const values={kind,display_name:name.trim()};
  const rows=await checked(accounts().update(values).eq('owner_id',current.id).select('kind'));
  if(!rows.length)await checked(accounts().insert(values));
}

const teams=()=>db.from('coach_teams');
const fields={name:'name',club:'club',coachName:'coach_name',email:'email',phone:'phone'};
const unpack=row=>({id:row.id,coach:current.id,...Object.fromEntries(Object.entries(fields).map(([key,column])=>[key,row[column]])),
  roster:row.roster,revision:row.revision,created:row.created_at});
export async function loadTeams(){
  const rows=await checked(teams().select('*').order('name').limit(200));
  return Object.fromEntries(rows.map(row=>[row.id,unpack(row)]));
}
// A saved team carries the revision it was read at, so a change made on another device is never overwritten.
export async function saveTeam(team){
  const values={...Object.fromEntries(Object.entries(fields).map(([key,column])=>[column,(team[key]||'').trim()])),roster:team.roster};
  try{
    const rows=await checked(team.revision
      ?teams().update({...values,revision:team.revision+1,updated_at:new Date().toISOString()}).eq('id',team.id).eq('revision',team.revision).select()
      :teams().insert({id:team.id,...values}).select(),'Couldn’t save your team. Check your connection and try again.');
    if(!rows.length)throw Error('This team changed on another device. Close this and open it again.');
    return unpack(rows[0]);
  }catch(error){
    if(error.code==='23505')throw Error(`You already have a team called ${team.name}.`);
    if(error.code==='23514')throw Error('Something here is too long. A team can have 60 players, and names up to 80 letters.');
    throw error;
  }
}
export async function deleteTeam(id){
  await checked(teams().delete().eq('id',id).select('id'),'Couldn’t delete the team. Check your connection and try again.');
}

// A team's own schedule. A game's day and time are separate on AWS, because the time isn't always known.
const games=()=>db.from('team_games');
const unpackGame=row=>({id:row.id,squad:row.team_id,coach:row.owner_id,when:row.day+(row.tip?`T${row.tip.slice(0,5)}`:''),
  opponent:row.opponent,side:row.side,place:row.place,event:row.event,us:row.us,them:row.them,ref:row.ref});
const packGame=game=>({day:game.when.slice(0,10),tip:game.when.slice(11)||null,opponent:game.opponent,side:game.side,place:game.place,event:game.event,us:game.us,them:game.them,ref:game.ref||''});
const gameProblem='Couldn’t save the schedule. Check your connection and try again.';
export async function loadGames(){
  const all=[];
  // AWS answers with at most 1,000 rows at a time.
  for(let from=0;;from+=1000){
    const rows=await checked(games().select('*').order('day').order('id').range(from,from+999));
    all.push(...rows);
    if(rows.length<1000)return Object.fromEntries(all.map(row=>[row.id,unpackGame(row)]));
  }
}
export async function addGames(list){
  await checked(games().insert(list.map(game=>({id:game.id,team_id:game.squad,...packGame(game)}))).select('id'),gameProblem);
}
export async function changeGame(game){
  const rows=await checked(games().update({...packGame(game),updated_at:new Date().toISOString()}).eq('id',game.id).select('id'),gameProblem);
  if(!rows.length)throw Error('This game was deleted on another device.');
}
export async function deleteGame(id){
  await checked(games().delete().eq('id',id).select('id'),'Couldn’t delete the game. Check your connection and try again.');
}

// Parents. A coach shares one link for each team and approves who joins. A parent only ever gets their own players back.
const invites=()=>db.from('team_invites'),members=()=>db.from('team_members');
export async function loadInvites(){
  return Object.fromEntries((await checked(invites().select('team_id,code').limit(200))).map(row=>[row.team_id,row.code]));
}
// A new link replaces the old one, which stops working.
export async function makeInvite(team){
  await removeInvite(team);
  return (await checked(invites().insert({team_id:team}).select('code'),'Couldn’t make a link. Check your connection and try again.'))[0].code;
}
export async function removeInvite(team){
  await checked(invites().delete().eq('team_id',team).select('team_id'),'Couldn’t change the link. Check your connection and try again.');
}
export async function loadMembers(){
  const rows=await checked(members().select('*').order('created_at').limit(1000));
  return rows.map(row=>({id:row.id,squad:row.team_id,parentName:row.parent_name,player:row.player_name,number:row.player_number,playerId:row.player_id,status:row.status}));
}
export async function approveMember(id,playerId){
  const rows=await checked(members().update({status:'in',player_id:playerId}).eq('id',id).select('id'),'Couldn’t save that. Check your connection and try again.');
  if(!rows.length)throw Error('This request was taken back.');
}
export async function removeMember(id){
  await checked(members().delete().eq('id',id).select('id'),'Couldn’t save that. Check your connection and try again.');
}
export async function openInvite(code){
  const [row]=await checked(db.rpc('team_invite',{invite:code}),'Can’t open this link right now. Check your connection and try again.');
  return row?{id:row.team_id,name:row.name,club:row.club,coachName:row.coach_name}:null;
}
export async function joinTeam({code,player,number}){
  try{await checked(db.rpc('join_team',{invite:code,player,jersey:number}),'Couldn’t send your request. Check your connection and try again.')}
  catch(error){
    if(error.code==='QT001')throw Error('This link no longer works. Ask the coach for a new one.');
    if(error.code==='QT002')throw Error('Add your name in Your details first.');
    if(error.code==='QT003')throw Error('There are too many requests right now. Ask the coach to look at them first.');
    throw error;
  }
}
export async function loadPlayers(){
  return (await checked(db.rpc('my_players'))).map(row=>({id:row.id,squad:row.team_id,status:row.status,playerId:row.player_id,player:row.player_name,number:row.player_number,
    team:{id:row.team_id,name:row.team_name,club:row.club,coachName:row.coach_name}}));
}

// A director's tournaments. `seen` is when the last change we have was made, so only newer ones are fetched. It looks
// back a little further, because a change that was still being saved then can appear late.
const tournamentProblem='Can’t reach your account. Check your connection and try again.';
export async function loadTournaments(seen=''){
  const tournaments=(await checked(db.from('tournaments').select('id,deleted_at').order('id').limit(1000),tournamentProblem)).map(row=>({id:row.id,deleted:Boolean(row.deleted_at)}));
  const rows=[];let cursor=seen;
  const since=seen&&new Date(Date.parse(seen)-30e3).toISOString();
  for(let from=0;;from+=1000){
    let query=db.from('tournament_records').select('*');
    if(since)query=query.gt('updated_at',since);
    const page=await checked(query.order('tournament_id').order('kind').order('id').range(from,from+999),tournamentProblem);
    for(const row of page){
      if(row.updated_at>cursor)cursor=row.updated_at;
      rows.push({tour:row.tournament_id,kind:row.kind,id:row.id,data:row.data,revision:row.revision});
    }
    if(page.length<1000)return {tournaments,rows,cursor};
  }
}
// The rows that changed somewhere else, or null when the tournament was deleted.
export async function saveTournament(tournament,changes){
  try{return await checked(db.rpc('save_tournament',{tournament,changes}),tournamentProblem)}
  catch(error){
    if(error.code==='QT005')return null;
    if(error.code==='QT004'||error.code==='23514')throw Error('This tournament is too big to save to your account.');
    if(error.code==='QT006')throw Error('Your account has 100 tournaments. Delete one you no longer need.');
    throw error;
  }
}
export const deleteTournament=tournament=>checked(db.rpc('delete_tournament',{tournament}),'Couldn’t delete the tournament. Check your connection and try again.');
// Connected tournaments. Our server keeps the keys and reads Exposure Events for us.
export async function link(input){
  const {data}=await db.auth.getSession();
  if(!data?.session)throw Error('You’ve been signed out. Sign in again to continue.');
  let response,value;
  try{response=await fetch('/connect/link',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+data.session.access_token},body:JSON.stringify(input)})}
  catch{throw Error('Can’t reach QuantaTracker. Check your connection and try again.')}
  try{value=await response.json()}catch{value=null}
  if(!response.ok||!value)throw Object.assign(Error(value?.error||'Can’t check Exposure Events right now.'),{status:response.status});
  return value;
}
