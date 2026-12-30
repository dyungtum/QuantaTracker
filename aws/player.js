import {checked as query,db,ready,signInUrl,signOut,user} from './cloud.js';
import {change,create,settled} from './play.js';
export {ready};
export const linkedProfile=()=>!!user();
export function enter(){location.assign(user()?'/?play=1':signInUrl('/?play=1'))}
export const leave=()=>signOut('/?play=1');
const checked=call=>query(call,'Could not sync your games. Check your connection and try again.');
const games=()=>db.from('player_games');
const profiles=()=>db.from('player_profiles');
export async function rename(name){
  name=name.trim().slice(0,24);
  if(!name)throw Error('Enter a display name.');
  const rows=await checked(profiles().update({display_name:name}).eq('owner_id',user().id).select());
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
      return {sessions:rows.map(unpack),name:profile?.display_name||user()?.name||'My court'};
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
