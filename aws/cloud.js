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
const unpackGame=row=>({id:row.id,squad:row.team_id,coach:current.id,when:row.day+(row.tip?`T${row.tip.slice(0,5)}`:''),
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
