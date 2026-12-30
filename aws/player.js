import {createClient} from '@aws-amplifygen3/backend-client-js';
import {change,create,settled} from './play.js';
const db=createClient(process.env.AMPLIFY_BACKEND_URL,process.env.AMPLIFY_BACKEND_PUBLISHABLE_KEY);
let current=null;
export const ready=db.auth.getSession().then(({data})=>{current=data?.session?.user??null}).catch(()=>{});
export const linkedProfile=()=>!!current;
export function enter(){
  if(current)location.assign('/?play=1');
  else location.assign(db.auth.hostedSignInUrl({redirectUri:location.origin+'/?play=1'}));
}
export async function leave(){
  const {error}=await db.auth.signOut();
  if(error)throw Error('Could not sign out. Please try again.');
  localStorage.setItem('quanta-logout',String(Date.now()));
  location.replace('/?play=1');
}
window.addEventListener('storage',event=>{if(event.key==='quanta-logout')location.reload()});
async function checked(query){
  const {data,error,status}=await query;
  if(error)throw Object.assign(Error(status===401?'Sign in again to open your games.':'Could not sync your games. Check your connection and try again.'),{status});
  return data;
}
const games=()=>db.from('player_games');
const profiles=()=>db.from('player_profiles');
export async function rename(name){
  name=name.trim().slice(0,24);
  if(!name)throw Error('Enter a display name.');
  const rows=await checked(profiles().update({display_name:name}).eq('owner_id',current.id).select());
  if(!rows.length)await checked(profiles().insert({display_name:name}));
  return name;
}
export function profileStore(){
  const cache=new Map();
  const unpack=r=>({...r.game,id:r.id,version:r.revision});
  const remember=r=>{const game=unpack(r);cache.set(game.id,game);return game};
  async function read(id){
    const row=await checked(games().select().eq('id',id).maybeSingle());
    if(!row)throw Error('Game unavailable. Refresh your history.');
    return remember(row);
  }
  return {cloud:true,remote:false,
    async list(){
      const [rows,profile]=await Promise.all([checked(games().select().order('started_at',{ascending:false}).limit(100)),checked(profiles().select('display_name').maybeSingle())]);
      return {sessions:rows.map(unpack),name:profile?.display_name||current?.name||'My court'};
    },
    get:async id=>({session:await read(id)}),
    async create(input){
      const game=create({...input,id:crypto.randomUUID(),by:'player',at:new Date().toISOString()});
      return remember(await checked(games().insert({game}).select().single()));
    },
    async change(id,command){
      const prior=cache.get(id)||await read(id);
      const game=change(prior,{at:new Date().toISOString(),...command});
      if(game.version===prior.version)return prior;
      const row=await checked(games().update({game,revision:game.version}).eq('id',id).eq('revision',prior.version).select().maybeSingle());
      if(!row)throw Error('This game changed on another device. Reopen it before scoring.');
      return remember(row);
    },
    async remove(id){
      const prior=cache.get(id)||await read(id);
      const rows=await checked(games().delete().eq('id',id).eq('revision',prior.version).select('id'));
      if(!rows.length)throw Error('Reopen the updated game before deleting it.');
      cache.delete(id);
    },
    tracks:async id=>settled(await read(id)).filter(e=>e.trace)
  };
}
