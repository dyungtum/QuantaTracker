// Final scores shared with Exposure Events for a connected tournament. A game remembers the last score both sides agreed
// on, so we can tell who changed it since. Nobody's score is ever replaced without someone choosing that.
//   game.outside = { now: the score there, was: the one before we sent it, at: when we sent it }
//   game.clash   = the score there when both sides changed it, or 'none' when one we sent never showed up
const settling = 15 * 60e3;
const whole = value => value !== '' && value != null && Number.isSafeInteger(+value) && +value >= 0 && +value < 1000;
export const scoreOf = game => game?.status === 'final' && whole(game.hs) && whole(game.as) ? `${+game.hs}-${+game.as}` : '';

export function scoresToSend(games, teams) {
  const number = value => /^\d{1,15}$/.test(value || '') ? +value : 0;
  return games.flatMap(game => {
    const score = scoreOf(game), known = game.outside || {}, home = number(teams[game.home]?.ext), away = number(teams[game.away]?.ext), ext = number(game.ext);
    // Exposure shows a game with no score as 0 to 0, so that isn't a result.
    if (!score || score === '0-0' || score === known.now || game.clash || !home || !away || !ext) return [];
    return [{ id: ext, home, away, hs: +game.hs, as: +game.as, was: [known.now, known.was].filter(Boolean) }];
  });
}
// After sending: what Exposure has now, or the different score it had instead.
export function afterSending(game, sent, reply, at) {
  if (reply.theirs) return { ...game, clash: reply.theirs };
  if (!reply.done) return game;
  const { clash, ...rest } = game, before = game.outside?.now, now = `${sent.hs}-${sent.as}`;
  return { ...rest, outside: { now, ...before && before !== now ? { was: before } : {}, at } };
}
// An update arrived. `theirs` is Exposure's score, or ''. Returns the game to keep, or null to take the game from Exposure.
export function settle(game, theirs, now) {
  const ours = scoreOf(game), known = game.outside || {}, { clash, ...clear } = game, age = known.at ? Date.parse(now) - Date.parse(known.at) : Infinity;
  const played = ['live', 'forfeit'].includes(game.status) || Boolean(game.scoring?.events?.length || game.scoring?.audit?.length);
  if (!theirs) {
    if (!played && !ours) return null;
    return ours && known.at && known.now === ours && age > settling && !clash ? { ...game, clash: 'none' } : game;
  }
  if (!ours) return played ? game : null;
  if (theirs === ours) return known.now === ours ? clear : { ...clear, outside: { now: ours } };
  // Their answer can be a few minutes old, and ours can still be on its way.
  if (theirs === known.was && age < settling || theirs === known.now) return clear;
  if (ours === known.now && !played) return null;
  return { ...game, clash: theirs };
}
// The director chooses. Keeping ours sends it again. Taking theirs needs no sending.
export function chooseScore(game, keep) {
  const { clash, outside, ...rest } = game;
  if (!clash) return game;
  if (keep || clash === 'none') return clash === 'none' ? rest : { ...rest, outside: { now: clash } };
  const [hs, as] = clash.split('-').map(Number);
  return { ...rest, hs, as, outside: { now: clash } };
}
