// Two ways to read many shots at once: where they come from (heat) and how often they go in (zones).
// Free throws all come from one spot, so neither view counts them.
import { floorHalf, halfPoint } from './court.js';
import { youthCourt as c } from './gamecast.js';

const middle = c.width / 2, join = c.rim + Math.sqrt(c.arc ** 2 - c.corner ** 2);
const rimRange = 5, midEdge = 40, topEdge = 32;
const at = shot => halfPoint(shot.spot, 'home', shot.court || c, c, shot.basket);
const degrees = ([x, y]) => Math.atan2(y - middle, x - c.rim) * 180 / Math.PI;
export const fieldShots = shots => shots.filter(shot => shot.spot && shot.value > 1);

// Sides are the shooter's own left and right, facing the basket. The label sits at x, y.
export const areas = {
  rim: { name: 'At the rim', x: c.rim + .4, y: middle },
  midRight: { name: 'Right side', x: 11.6, y: middle - 12 }, mid: { name: 'Middle', x: c.rim + 13, y: middle }, midLeft: { name: 'Left side', x: 11.6, y: middle + 12 },
  cornerRight: { name: 'Right corner', x: 7, y: 1.5 }, cornerLeft: { name: 'Left corner', x: 7, y: c.width - 1.5 },
  wingRight: { name: 'Right wing', x: 27.5, y: middle - 18.5 }, top: { name: 'Top of the arc', x: 35, y: middle }, wingLeft: { name: 'Left wing', x: 27.5, y: middle + 18.5 },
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

const n = value => value.toFixed(2);
const wrap = (team, marks) => `<div class="gc-court" data-show="home">${floorHalf(c, 'home', team, marks)}</div>`;
const inside = `M0 ${middle - c.corner}H${n(join)}A${c.arc} ${c.arc} 0 0 1 ${n(join)} ${middle + c.corner}H0Z`;
const ring = `M${c.rim - rimRange} ${middle}a${rimRange} ${rimRange} 0 1 0 ${2 * rimRange} 0a${rimRange} ${rimRange} 0 1 0 ${-2 * rimRange} 0Z`;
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

export function zoneMap(shots, team) {
  const found = byArea(shots), far = (degree, length = 90) => { const r = degree * Math.PI / 180; return `${n(c.rim + length * Math.cos(r))} ${n(middle + length * Math.sin(r))}`; };
  const center = `M${c.rim} ${middle}`;
  const fan = (from, to) => `${center}L${far(from)}L${far((from + to) / 2)}L${far(to)}Z`;
  const wing = sign => `${center}L${far(sign * topEdge)}L${n(join)} ${middle + sign * 90}L${n(join)} ${middle + sign * c.corner}Z`;
  const shapes = {
    rim: [ring, ''], mid: [fan(-midEdge, midEdge), 'near'], midRight: [fan(-180, -midEdge), 'near'], midLeft: [fan(midEdge, 180), 'near'],
    top: [fan(-topEdge, topEdge), 'deep'], wingRight: [wing(-1), 'deep'], wingLeft: [wing(1), 'deep'],
    cornerRight: [`M0 0H${n(join)}V${middle - c.corner}H0Z`, ''], cornerLeft: [`M0 ${c.width}H${n(join)}V${middle + c.corner}H0Z`, ''],
  };
  const floor = `M0 0H${c.length / 2}V${c.width}H0Z`;
  const rate = line => Math.round(line.makes / line.attempts * 100);
  return wrap(team, `<clipPath id="shot-near"><path clip-rule="evenodd" d="${inside}${ring}"/></clipPath><clipPath id="shot-deep"><path clip-rule="evenodd" d="${floor}${inside}"/></clipPath>
    <clipPath id="shot-floor"><path d="${floor}"/></clipPath><g clip-path="url(#shot-floor)">${Object.entries(shapes).map(([key, [path, clip]]) => { const line = found[key];
      return `<g ${clip ? `clip-path="url(#shot-${clip})"` : ''}><path class="shot-zone${!line || line.attempts < enough ? ' few"' : `" style="--n:${n(line.makes / line.attempts)}"`} d="${path}"/></g>`; }).join('')}</g><g class="shot-lines">${arc}</g>
    ${Object.entries(found).map(([key, line]) => { const { name, x, y } = areas[key], corner = key.startsWith('corner');
      return `<g class="shot-label" role="img" aria-label="${name}, ${line.makes} of ${line.attempts} made, ${rate(line)}%" transform="translate(${n(x)} ${n(y)})">${corner
        ? `<text class="one" y=".8">${rate(line)}% · ${line.makes}/${line.attempts}</text>` : `<text y=".5">${rate(line)}%</text><text class="small" y="3.1">${line.makes}/${line.attempts}</text>`}</g>`; }).join('')}`);
}
