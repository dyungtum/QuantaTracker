// A coach's own teams. Each one keeps a roster that fills in every tournament the coach enters, and a change to it
// reaches the tournaments that aren't over. Nothing here draws or saves anything.
const spare = number => String(number ?? '').trim().replace(/^0+(?=[1-9]\d*$)/, '');
export const cleanRoster = roster => (roster || []).map(({ playerId, num, name }) => ({ playerId, num: String(num ?? '').trim(), name: String(name ?? '').trim() }));

// The first thing wrong with a roster: a player without a name, or a jersey number used twice.
export function rosterIssue(roster) {
  const numbers = new Set();
  for (const player of roster) {
    if (!player.name) return { player, field: 'name', message: player.num ? `Add a name for jersey ${player.num}.` : 'Enter a name for every player.' };
    const number = spare(player.num);
    if (number && numbers.has(number)) return { player, field: 'num', message: `Jersey ${number} is listed twice. Give each player a unique number.` };
    if (number) numbers.add(number);
  }
  return null;
}

// Makes the same changes to another copy of the roster, and leaves its own changes alone, such as a guest player who
// joined for one tournament. `keep` holds players who already played there, so they are never taken off.
export function mergeRoster(target, before, after, keep = new Set()) {
  const was = new Map(before.map(player => [player.playerId, player])), now = new Map(after.map(player => [player.playerId, player]));
  const changed = new Set(), blanked = [];
  const merged = target.filter(player => !was.has(player.playerId) || now.has(player.playerId) || keep.has(player.playerId)).map(player => {
    const old = was.get(player.playerId), next = now.get(player.playerId);
    if (!old || !next) return player;
    const patch = Object.fromEntries(['num', 'name'].filter(key => old[key] !== next[key]).map(key => [key, next[key]]));
    if ('num' in patch) changed.add(player.playerId);
    return Object.keys(patch).length ? { ...player, ...patch } : player;
  });
  const there = new Set(merged.map(player => player.playerId));
  for (const player of after) if (!was.has(player.playerId) && !there.has(player.playerId)) { merged.push({ ...player }); changed.add(player.playerId); }
  // Two players can't share a number. The one already wearing it there keeps it.
  const taken = new Set(merged.filter(player => !changed.has(player.playerId)).map(player => spare(player.num)).filter(Boolean));
  const roster = merged.map(player => {
    const number = spare(player.num);
    if (!changed.has(player.playerId) || !number) return player;
    if (taken.has(number)) { blanked.push(player.name); return { ...player, num: '' }; }
    taken.add(number);
    return player;
  });
  return { roster, blanked };
}

// Everyone on this team who checked in or has a play in one of its games.
export function playedFor(team, games) {
  const ids = new Set((team.roster || []).map(player => player.playerId)), found = new Set();
  for (const game of Object.values(games)) {
    if (game.home !== team.id && game.away !== team.id) continue;
    const side = game.home === team.id ? 'home' : 'away';
    for (const event of game.scoring?.events || []) if (event.side === side && ids.has(event.playerId)) found.add(event.playerId);
    for (const id of game.checkins || []) if (ids.has(id)) found.add(id);
  }
  return found;
}

// Saves a coach's team and carries its roster changes to their entries that are still open. `before` is the roster the
// coach started from, so a change made in another tab isn't undone. Returns the records to save.
export function saveSquad({ squads, teams, games }, { id, coach, details = {}, before, after, at, open, skip = '' }) {
  const current = squads[id];
  if (current && current.coach !== coach) throw new Error('This team belongs to another coach.');
  const saved = cleanRoster(current?.roster), roster = current ? mergeRoster(saved, before || saved, after).roster : cleanRoster(after);
  const entries = {}, blanked = [];
  for (const team of current ? Object.values(teams) : []) {
    if (team.squad !== id || team.coach !== coach || team.id === skip || !open(team)) continue;
    const held = cleanRoster(team.roster), merged = mergeRoster(held, saved, roster, playedFor(team, games));
    if (JSON.stringify(merged.roster) === JSON.stringify(held)) continue;
    entries[team.id] = { ...team, roster: merged.roster };
    blanked.push(...merged.blanked);
  }
  return { squads: { [id]: { ...current, ...details, coach, roster, created: current?.created || at } }, teams: entries, blanked: [...new Set(blanked)] };
}

// A list pasted from a spreadsheet, a message or an email: one player per line, with the number before or after the name.
const headings = /^(no\.?|num(ber)?|#|jersey|name|player( name)?|first( name)?|last( name)?|surname)$/i;
export function readRoster(text) {
  const players = [];
  for (const line of String(text || '').split(/\r?\n/)) {
    const comma = !/[\t;]/.test(line) && line.includes(',');
    let cells = line.split(/[\t;,]/).map(cell => cell.replace(/\s+/g, ' ').trim()).filter(Boolean);
    if (!cells.length || cells.every(cell => headings.test(cell))) continue;
    if (cells.length === 1) {
      const [, first, middle, last] = cells[0].match(/^(#?\d{1,2}(?=\s))?\s*[-–.:]?\s*(.*?)(?:\s+(#?\d{1,2}))?$/) || [];
      cells = [first || last, first && last ? `${middle} ${last}` : middle].filter(Boolean);
    }
    const at = cells.findIndex(cell => /^#?\d{1,2}$/.test(cell)), num = at < 0 ? '' : cells[at].replace('#', '');
    const names = cells.filter((_, i) => i !== at).filter(cell => /\p{L}/u.test(cell));
    // "Ellis, Alex" is a last name first. In spreadsheet columns the first name comes first.
    const name = (comma && names.length === 2 ? names.reverse() : names).join(' ');
    if (num || name) players.push({ num, name });
  }
  return players;
}
