// Made-up schedules for trying an import. Dates follow today, so the samples never look out of date.
const add = (day, days) => new Date(Date.parse(day) + days * 86400000).toISOString().slice(0, 10);
const us = day => `${+day.slice(5, 7)}/${+day.slice(8)}/${day.slice(0, 4)}`;
const pools = [
  ['14U Boys', 'A', ['Eastside Elite', 'Metro Storm', 'North Valley Hoops']], ['14U Boys', 'B', ['Capital City Kings', 'Riverside Wolves', 'Lake County Flight']],
  ['16U Girls', 'A', ['Summit Basketball Club', 'Harbor Lightning', 'Central Phoenix', 'West End Select']],
];
const pairs = [[0, 1], [2, 3], [0, 2], [1, 3], [0, 3], [1, 2]];
const clock = minutes => `${(Math.floor(minutes / 60) + 11) % 12 + 1}:${String(minutes % 60).padStart(2, '0')} ${minutes < 720 ? 'AM' : 'PM'}`;
function games(today) {
  const day = add(today, 13), list = [];
  for (const [division, pool, teams] of pools) for (const [a, b] of pairs) if (teams[a] && teams[b]) list.push({ division, pool, home: teams[a], away: teams[b], type: 'Pool' });
  // Interleave the pools, so nobody plays twice in a row on the same court.
  const order = [0, 3, 6, 1, 4, 7, 2, 5, 8, 9, 10, 11].map(i => list[i]);
  const placed = order.map((game, i) => ({ ...game, date: us(day), time: clock(540 + 60 * Math.floor(i / 2)), court: `Court ${i % 2 + 1}` }));
  const later = [['14U Boys', '1st Pool A', '2nd Pool B', 'Semifinal'], ['14U Boys', '1st Pool B', '2nd Pool A', 'Semifinal'], ['16U Girls', 'Seed 1', 'Seed 2', 'Championship'], ['14U Boys', 'Winner of Game 13', 'Winner of Game 14', 'Championship']];
  later.forEach(([division, home, away, type], i) => placed.push({ division, pool: '', home, away, type, date: us(add(day, 1)), time: clock(600 + 60 * Math.floor(i / 2)), court: `Court ${i % 2 + 1}` }));
  return placed.map((game, i) => ({ ...game, id: i + 1 }));
}
export function sampleSchedule(today) {
  const rows = games(today).map(game => [game.id, game.date, game.time, game.division, game.pool, game.home, game.away, 'Lincoln High School', game.court, game.type]);
  return [['Game #', 'Date', 'Time', 'Division', 'Pool', 'Home Team', 'Away Team', 'Gym', 'Court', 'Type'], ...rows].map(row => row.join(',')).join('\r\n') + '\r\n';
}
const firsts = ['Jaden', 'Maya', 'Marcus', 'Ava', 'Eli', 'Zoe', 'Noah', 'Kira'], lasts = ['Brooks', 'Lane', 'Ortiz', 'Shaw', 'Price', 'Dunn', 'Wells', 'Frost'];
export function sampleExposure(today) {
  const teams = pools.flatMap(([division, pool, names], p) => names.map((name, t) => ({ id: 100 + p * 10 + t, name, division, divisionId: division === '14U Boys' ? 1 : 2, pool,
    players: Array.from({ length: 8 }, (_, i) => ({ id: (100 + p * 10 + t) * 100 + i, number: String([3, 5, 11, 12, 21, 24, 32, 44][i]), name: `${firsts[(i + t) % 8]} ${lasts[(i * 3 + p + t) % 8]}` })) })));
  const side = name => { const team = teams.find(item => item.name === name); return { id: team?.id || null, name, pool: team?.pool || '', score: null }; };
  const list = games(today);
  return { event: { id: 0, name: 'Winter Tip-Off Classic', city: 'Springfield', start: list[0].date }, teams,
    games: list.map(game => ({ id: 5000 + game.id, date: game.date, time: game.time, division: game.division, divisionId: game.division === '14U Boys' ? 1 : 2,
      venue: 'Lincoln High School', court: game.court, bracket: game.type === 'Pool' ? '' : game.type, home: side(game.home), away: side(game.away) })) };
}
