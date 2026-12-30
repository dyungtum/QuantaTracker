// Two ways to read many shots at once: where they come from (heat) and how often they go in (zones).
// Free throws all come from one spot, so neither view counts them.
import { floorHalf, halfPoint } from './court.js';
import { youthCourt as c } from './gamecast.js';

const n = value => value.toFixed(2);
const middle = c.width / 2, join = c.rim + Math.sqrt(c.arc ** 2 - c.corner ** 2);
const rimRange = 5, midEdge = 40, topEdge = 32;
const at = shot => halfPoint(shot.spot, 'home', shot.court || c, c, shot.basket);
const degrees = ([x, y]) => Math.atan2(y - middle, x - c.rim) * 180 / Math.PI;
export const fieldShots = shots => shots.filter(shot => shot.spot && shot.value > 1);

// Sides are the shooter's own left and right, facing the basket.
export const areas = {
  rim: 'At the rim', midLeft: 'Left side', mid: 'Middle', midRight: 'Right side',
  cornerLeft: 'Left corner', wingLeft: 'Left wing', top: 'Top of the arc', wingRight: 'Right wing', cornerRight: 'Right corner',
};
// The scorebook decides whether a shot was a 2 or a 3. Its spot only decides which area of those.
export function areaOf(shot) {
  const point = at(shot), angle = degrees(point), side = point[1] < middle ? 'Right' : 'Left';
  if (shot.value === 3) return point[0] < join && Math.abs(point[1] - middle) > c.corner - 1.2 ? 'corner' + side : Math.abs(angle) < topEdge ? 'top' : 'wing' + side;
  return Math.hypot(point[0] - c.rim, point[1] - middle) < rimRange ? 'rim' : Math.abs(angle) < midEdge ? 'mid' : 'mid' + side;
}
export function byArea(shots) {
  const out = {};
  for (const shot of fieldShots(shots)) {
    const line = out[areaOf(shot)] ||= { makes: 0, attempts: 0 };
    line.attempts++;
    if (shot.made) line.makes++;
  }
  return out;
}

// Every view is the same picture: the basket at the top and the floor down to 42 feet. A longer heave sits at the edge.
const deepest = 41;
export const onChart = shot => {
  if (!shot.spot) return shot;
  const far = shot.basket ? shot.basket === 'right' : shot.spot.x > 47;
  return { ...shot, spot: { ...shot.spot, x: far ? Math.max(shot.spot.x, 94 - deepest) : Math.min(shot.spot.x, deepest) } };
};
const wrap = (team, marks) => `<div class="gc-court" data-show="home">${floorHalf(c, 'home', team, marks)}</div>`;
const inside = `M0 ${middle - c.corner}H${n(join)}A${c.arc} ${c.arc} 0 0 1 ${n(join)} ${middle + c.corner}H0Z`;
const arc = `<path d="${inside}"/>`, lane = `<path d="M0 ${middle - c.lane / 2}H${c.ft}V${middle + c.lane / 2}H0M${c.ft} ${middle - 6}a6 6 0 0 1 0 12M${c.rim - 1.25} ${middle - 3}v6"/><circle cx="${c.rim}" cy="${middle}" r=".75"/>`;
// A percentage from one or two shots says little, so an area gets its color from its third.
export const enough = 3;

// Each cell takes in the shots around it, so a few shots still read as an area.
export function heat(shots) {
  const points = fieldShots(shots).map(at), size = 1.05, wide = size * Math.sqrt(3), spread = 2 * 2.5 ** 2, cells = [];
  for (let row = 0, y = 0; y <= c.width + size; row++, y += size * 1.5) for (let x = row % 2 ? wide / 2 : 0; x <= c.length / 2 + wide; x += wide) {
    const near = points.reduce((sum, [px, py]) => sum + Math.exp(-((px - x) ** 2 + (py - y) ** 2) / spread), 0);
    if (near > .2) cells.push({ x, y, near });
  }
  const peak = Math.max(...cells.map(cell => cell.near));
  return cells.map(({ x, y, near }) => ({ x, y, heat: (near / peak) ** .6 }));
}
export function heatMap(shots, team) {
  const hex = Array.from({ length: 6 }, (_, i) => `${n(.98 * Math.sin(i * Math.PI / 3))} ${n(.98 * Math.cos(i * Math.PI / 3))}`).join('L');
  return wrap(team, `<clipPath id="shot-floor"><rect width="${c.length / 2}" height="${c.width}"/></clipPath><rect class="shot-night" width="${c.length / 2}" height="${c.width}"/><g class="shot-heat" clip-path="url(#shot-floor)">${heat(shots).map(cell =>
    `<path transform="translate(${n(cell.x)} ${n(cell.y)})" style="--n:${n(cell.heat)}" d="M${hex}Z"/>`).join('')}</g><g class="shot-lines">${arc}${lane}</g>`);
}

// The zone picture is drawn like a transit map, not to scale: the corners and the rim are wider than on a real floor, so
// every number has room. Which area a shot belongs to always comes from the real distances above.
const cut = 6.8, bowl = 7.2, floorEnd = 42;
const flip = x => c.width - x;
const polar = (radius, degree) => { const r = degree * Math.PI / 180; return [middle - radius * Math.sin(r), c.rim + radius * Math.cos(r)]; };
const bend = [cut, c.rim + Math.sqrt(c.arc ** 2 - (middle - cut) ** 2)];
const zones = (() => {
  const near = polar(bowl, midEdge), far = polar(c.arc, midEdge), split = polar(c.arc, topEdge);
  const bowlTop = middle - Math.sqrt(bowl ** 2 - c.rim ** 2), end = middle - (floorEnd - c.rim) * Math.tan(topEdge * Math.PI / 180);
  // One side is drawn, and the other is its mirror. `turn` keeps each curve bending the right way.
  const side = (m, turn) => {
    const at = ([x, y]) => `${n(m(x))} ${n(y)}`;
    return {
      corner: `M${at([0, 0])}L${at([cut, 0])}L${at(bend)}L${at([0, bend[1]])}Z`,
      wing: `M${at([0, bend[1]])}L${at(bend)}A${c.arc} ${c.arc} 0 0 ${turn} ${at(split)}L${at([end, floorEnd])}L${at([0, floorEnd])}Z`,
      mid: `M${at([cut, 0])}L${at([bowlTop, 0])}A${bowl} ${bowl} 0 0 ${turn} ${at(near)}L${at(far)}A${c.arc} ${c.arc} 0 0 ${1 - turn} ${at(bend)}Z`,
    };
  };
  const left = side(x => x, 0), right = side(flip, 1), pair = ([x, y]) => `${n(x)} ${n(y)}`, mirror = ([x, y]) => pair([flip(x), y]);
  return {
    cornerLeft: [left.corner, cut / 2, 9.6], cornerRight: [right.corner, flip(cut / 2), 9.6],
    wingLeft: [left.wing, 4.9, 25.4], wingRight: [right.wing, flip(4.9), 25.4],
    midLeft: [left.mid, 12.4, 12.6], midRight: [right.mid, flip(12.4), 12.6],
    top: [`M${pair(split)}A${c.arc} ${c.arc} 0 0 0 ${mirror(split)}L${n(flip(end))} ${floorEnd}L${n(end)} ${floorEnd}Z`, middle, 35],
    mid: [`M${pair(near)}A${bowl} ${bowl} 0 0 0 ${mirror(near)}L${mirror(far)}A${c.arc} ${c.arc} 0 0 1 ${pair(far)}Z`, middle, 20.6],
    rim: [`M${n(bowlTop)} 0A${bowl} ${bowl} 0 1 0 ${n(flip(bowlTop))} 0Z`, middle, 6.9],
  };
})();
// Most areas land between 20% and 70%, so the color changes there.
export const warmth = ({ makes, attempts }) => Math.min(1, Math.max(0, (makes / attempts - .2) / .5));

export function zoneMap(shots) {
  const found = byArea(shots), rate = line => Math.round(line.makes / line.attempts * 100);
  return `<svg class="shot-zones" viewBox="-1.5 -1.5 ${c.width + 3} ${floorEnd + 1.5}" role="group" aria-label="Shooting by area">
    ${Object.entries(zones).map(([key, [path, x, y]]) => {
      const line = found[key], few = !line || line.attempts < enough, tight = /^(corner|wing)/.test(key);
      return `<g class="shot-zone${few ? ' few' : ''}${tight ? ' tight' : ''}"${line ? ` role="img" aria-label="${areas[key]}, ${line.makes} of ${line.attempts} made, ${rate(line)}%"` : ' aria-hidden="true"'}>
        <path${few ? '' : ` style="--n:${n(warmth(line))}"`} d="${path}"/>${line ? `<text x="${n(x)}" y="${n(y + 1)}">${rate(line)}<tspan>%</tspan></text><text class="small" x="${n(x)}" y="${n(y + 4)}">${line.makes}/${line.attempts}</text>` : ''}</g>`;
    }).join('')}
    <g class="shot-rim" aria-hidden="true"><path d="M${middle - 2.6} .9h5.2"/><circle cx="${middle}" cy="2.1" r=".85"/></g></svg>`;
}
