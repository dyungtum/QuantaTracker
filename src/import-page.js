// The page that brings a tournament in from the system a director already uses. It draws itself, like Quick play, so a
// live score somewhere else never clears what someone has typed.
//
// To add a source: give it a row in `sources` with a panel that ends by calling review(plan). The review, the saving
// and later updates are shared.
import { addRosters, buildImport, isExposureTable, isGrid, missingColumns, nameFromExport, inferColumns, namesHidden, needsTies, planDates, planFromExposure, planProblem, readTable, rosterFields, scheduleFields, scheduleFromTable, usualLength, withoutNames } from './imports.js';
import { sampleExposure, sampleSchedule } from './import-samples.js';
import { calm } from './motion.js';

export const sources = [
  { id: 'exposure', name: 'Exposure Events', hint: 'Upload the schedule it exports.', icon: 'trophy', panel: 'exposurePanel' },
  { id: 'file', name: 'Any other system', hint: 'Upload an Excel or CSV schedule.', icon: 'list', panel: 'filePanel' },
];
export const sourceName = source => source?.type === 'file' ? 'your spreadsheet' : sources.find(item => item.id === source?.type)?.name || 'another system';

export function importPage({ S, esc, icon, infoTip, goIcon, dayName, clock, today, now, newId, save, toast, message, open, leave, gameTile, crest, account = () => false, keep = async () => {} }) {
  let root, state = fresh();
  function fresh(tour = '') { return { step: 'source', type: '', tour, plan: null, details: null, table: null, columns: null, file: '', rosterNote: '', given: null, shot: false, nameless: false, done: null, events: null, event: null, sample: false, all: false, busy: '', error: '', field: '' }; }
  // Keys stay in this variable only. Leaving the page or reloading clears them.
  let keys = { key: '', secret: '' };
  const $ = selector => root.querySelector(selector);
  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const tour = () => S.tours[state.tour];
  const err = field => state.error && state.field === field ? `<span class="field-err" id="import-error" role="alert">${esc(state.error)}</span>` : '';
  const invalid = field => state.error && state.field === field ? ' aria-invalid="true" aria-describedby="import-error"' : '';
  const top = (title, lead = '') => `<button type="button" class="ghost import-back" data-import="back">${icon('right')}${state.step === 'source' || state.tour && state.step === 'setup' ? state.tour ? esc(tour()?.name || 'Tournament') : 'Tournaments' : 'Back'}</button>
    <div class="gd-heading"><h1 tabindex="-1">${title}</h1></div>${lead ? `<p class="muted import-lead">${lead}</p>` : ''}`;

  /* The way in looks like game night: the arena, a big headline and a hoop to drop the file into. */
  const backButton = () => `<button type="button" class="ghost import-back" data-import="back">${icon('right')}${['source', 'done'].includes(state.step) || state.tour && state.step === 'setup' ? state.tour ? esc(tour()?.name || 'Tournament') : 'Tournaments' : 'Back'}</button>`;
  const arena = ({ eyebrow = '', title, lead = '', body = '', side = '', look = '' }) => `<section class="import-stage${look ? ` ${look}` : ''}"><div class="import-stage-words">${backButton()}${trail()}
    ${eyebrow ? `<p class="import-eyebrow">${eyebrow}</p>` : ''}<h1 tabindex="-1">${title}</h1>${lead ? `<p class="import-stage-lead">${lead}</p>` : ''}${body}</div>${side}</section>`;
  // Where this page sits: add the file, check it, done.
  const trail = () => {
    const at = state.step === 'done' ? 3 : state.step === 'review' && (state.nameless || !planProblem(state.plan)) ? 1 : 0;
    return `<ol class="import-trail" aria-label="Steps">${['Add schedule', 'Check it', state.tour ? 'Updated' : 'Imported'].map((name, i) => `<li${i === at ? ' aria-current="step"' : ''}${i < at ? ' class="past"' : ''}>${i < at ? icon('check') : `<i>${i + 1}</i>`}<span>${name}</span></li>`).join('')}</ol>`;
  };
  const steps = items => `<ol class="import-plays">${items.map(item => `<li><div>${item}</div></li>`).join('')}</ol>`;
  // The buttons to press in the other system, in order. The last one is the one people get wrong.
  const path = (...names) => `<span class="import-path">${names.map((name, i) => i === names.length - 1 ? `<b>${name}</b>` : `<span>${name}</span>`).join(icon('right'))}</span>`;
  const exportPath = () => `${path('Scores', 'Export', 'Default')} ${infoTip('Default lists one game in each row. Full and Condensed are grids, so they can’t be read.', 'Why Default')}`;
  const hoop = look => `<svg class="import-hoop${look ? ` ${look}` : ''}" viewBox="0 0 320 236" aria-hidden="true"><defs><radialGradient id="import-ball" cx=".36" cy=".3" r=".8"><stop offset="0" stop-color="#ffa45c"/><stop offset=".55" stop-color="#e56717"/><stop offset="1" stop-color="#8f3807"/></radialGradient></defs>
    <rect class="glass" x="42" y="42" width="236" height="134" rx="8"/><rect class="square" x="118" y="92" width="84" height="62" rx="3"/>
    <path class="rim back" d="M108 172a52 11 0 0 1 104 0"/>
    <g class="ball"><circle cx="160" cy="62" r="39" fill="url(#import-ball)"/><path d="M121 62h78M160 23v78M133 34c17 16 17 40 0 56M187 34c-17 16-17 40 0 56"/></g>
    <path class="net" d="M110 176l14 46M127 181l10 47M144 183l5 48M160 184v48M176 183l-5 48M193 181l-10 47M210 176l-14 46M113 188c30 10 64 10 94 0M118 203c27 9 57 9 84 0M122 217c25 8 51 8 76 0M127 181l22 50M144 183l27 48M176 183l-27 48M193 181l-22 50"/>
    <path class="rim" d="M108 172a52 11 0 0 0 104 0"/></svg>`;
  // The file someone added stays in view, with what we found in it.
  const size = bytes => bytes < 1024 ? `${bytes} bytes` : bytes < 1048576 ? `${Math.round(bytes / 1024)} KB` : `${(bytes / 1048576).toFixed(1)} MB`;
  const given = () => state.given && `<div class="import-file${state.error && state.field === 'file' ? ' bad' : ''}"><i>${icon('list')}</i><span><b>${esc(state.given.name)}</b><small>${esc(state.busy || state.given.note || size(state.given.size))}</small></span>${state.shot ? icon('check') : ''}</div>`;
  const picker = (note, label = 'Drop your file in the hoop', next = '') => `<div class="import-drop">${hoop(state.shot ? 'shot' : next ? 'stuck' : '')}
        ${given() ? `<div role="status">${given()}</div>` : `<b><span class="import-can-drop">${label}</span><span class="import-can-tap">Add your file</span></b>`}${err('file')}${next}
        ${state.busy || state.shot ? '' : `<label class="${next ? 'btn' : 'pri'}">${icon('plus')}${state.given ? next ? 'Add the new file' : 'Choose another file' : 'Choose a file'}<input type="file" class="vh" data-import-file="schedule" accept=".xlsx,.csv,.tsv,.txt"></label>
        ${note ? `<span>${note}</span>` : ''}`}</div>`;
  // What an import does, in one picture: their rows on the left become our live game.
  const promise = () => `<div class="import-promise" aria-hidden="true"><div class="import-sheet"><table><tr><th>Time</th><th>Away</th><th>Home</th></tr>${[['8:00', 'Owls', 'Rush'], ['9:00', 'Lightning', 'Summit'], ['10:00', 'Bears', 'Hawks'], ['11:00', 'Rush', 'Heat']].map((row, i) => `<tr${i === 1 ? ' class="on"' : ''}>${row.map(cell => `<td>${cell}</td>`).join('')}</tr>`).join('')}</table></div>
    <ul class="tiles">${gameTile({ home: 'demo-lightning', away: 'demo-select', live: true, first: { id: 'demo-lightning', name: 'Lakeside Lightning', score: 22 }, second: { id: 'demo-select', name: 'Summit Select', score: 20 }, top: '<span class="live-dot"></span><b>Live Q2</b>', lines: ['Court 1'] })}</ul></div>`;
  const panels = {
    sourcePanel: () => arena({ look: 'choose', title: 'Your schedule in.<br>Live stats out.', lead: 'Keep running your tournament where you do now. We add the scores and stats.', side: promise(),
      body: `<div class="import-choices">${sources.map(source => `<button type="button" data-import="source" data-id="${source.id}"><i>${icon(source.icon)}</i><span><b>${esc(source.name)}</b><small>${esc(source.hint)}</small></span>${icon('right')}</button>`).join('')}</div>` }),

    filePanel: () => `${arena({ eyebrow: 'Spreadsheet', title: state.tour ? 'Drop in the latest schedule' : 'Drop in your schedule', side: picker('Excel (.xlsx) or CSV'), body: steps([
        '<b>Save your schedule as a file</b>Almost any scheduling system can export one.', `<b>One row for each game</b>It needs a date and both teams. Times, divisions and courts help too.`, '<b>Drop it in</b>We work out the columns for you.']) })}
      <div class="import-more"><details data-keep-open class="card import-paste"><summary>Paste it instead</summary><label class="field">Copy the cells in your spreadsheet, then paste them here<textarea rows="6" data-import-paste spellcheck="false"></textarea></label>
          <button type="button" class="btn" data-import="paste">Use this schedule</button>${err('paste')}</details>
        ${state.tour ? '' : `<button type="button" class="ghost import-sample" data-import="sampleFile">${icon('download')}Download a sample</button>`}</div>`,

    exposurePanel: () => state.events ? `${top('Choose a tournament')}
      ${state.events.length ? `<ul class="rows card">${state.events.map(event => `<li><button type="button" class="row-open" data-import="event" data-id="${esc(event.id)}" aria-label="${esc(event.name)}"${state.busy ? ' disabled' : ''}></button>
        <span><span class="who-name">${esc(event.name)}</span><span class="sub-line">${esc([event.start && event.end && event.start !== event.end ? `${event.start} to ${event.end}` : event.start, event.city].filter(Boolean).join(' · '))}</span></span>
        <span class="row-end">${state.busy && String(state.event) === String(event.id) ? `<span class="muted">${esc(state.busy)}</span>` : goIcon()}</span></li>`).join('')}</ul>` : '<section class="card"><p class="muted">There are no active tournaments on this account.</p></section>'}${err('event')}`
      : `${arena({ eyebrow: 'Exposure Events', title: state.tour ? 'Drop in the latest schedule' : 'Drop in your schedule', side: picker('The Default export, a .csv file'), body: steps([
        '<b>Open your tournament</b>in your Exposure Events dashboard.', `<b>Export the schedule</b>${exportPath()}`, `<b>Drop it in</b>${state.tour ? 'Games move. Scores you already have stay.' : 'Every game, team and court comes with it.'}`]) })}
      <div class="import-more">${state.tour && !tour()?.source?.sample ? '' : `<button type="button" class="ghost import-sample" data-import="sampleEvent"${state.busy ? ' disabled' : ''}>${icon('play')}Try it with a sample</button>`}
      <details class="card import-connect" data-keep-open${tour()?.source?.event || ['key', 'secret', 'connect'].includes(state.field) ? ' open' : ''}><summary>Connect with keys instead</summary><form class="import-card" data-import-form="exposure" autocomplete="off">
        <p class="muted">In Exposure Events, open your dashboard and choose API. Copy both keys. ${infoTip(account() ? 'QuantaTracker keeps the keys on its server, where no one can read them from a browser, and uses them to keep this schedule up to date and send your final scores to Exposure. It brings in team names, game times and jersey numbers. Player names, birthdays, addresses and phone numbers stay behind.' : 'QuantaTracker uses the keys to read your schedule, then forgets them. They are never saved. It brings in team names, game times, player names and jersey numbers. Birthdays, addresses and phone numbers stay behind.', 'What happens to the keys')}</p>
        <label class="field">API key<input data-key="key" value="${esc(keys.key)}" autocomplete="off" autocapitalize="none" spellcheck="false"${invalid('key')}></label>${err('key')}
        <label class="field">Secret key<input data-key="secret" value="${esc(keys.secret)}" autocomplete="off" autocapitalize="none" spellcheck="false"${invalid('secret')}></label>${err('secret')}
        ${err('connect')}
        <div class="row"><button class="pri"${state.busy ? ' disabled' : ''}>${state.busy ? esc(state.busy) : state.tour && tour()?.source?.event ? 'Get the latest schedule' : 'Find my tournaments'}</button></div></form></details></div>`,

    reviewPanel: () => {
      const { plan, details } = state, problem = planProblem(state.nameless ? { ...plan, hidden: 0 } : plan), missing = state.table ? missingColumns(state.columns) : [];
      if (missing.length) return askColumns(missing);
      if (problem) return stopped(plan, problem);
      const result = preview(), dates = planDates(plan), games = [...plan.games].sort((a, b) => (a.when || a.date).localeCompare(b.when || b.date)), shown = state.all ? games : games.slice(0, 4);
      const count = (number, word) => `<div><dt>${number === 1 ? word : `${word}s`}</dt><dd>${number}</dd></div>`;
      const bracket = plan.games.filter(game => game.bracket).length, players = plan.teams.reduce((sum, team) => sum + (team.roster?.length || 0), 0);
      const days = dates.length > 1 ? `${dayName(dates[0])} to ${dayName(dates.at(-1))}` : dayName(dates[0]);
      return `<section class="import-stage import-band"><div class="import-stage-words">${backButton()}${trail()}<p class="import-eyebrow">${state.tour ? 'Ready to update' : 'Does this look right?'}</p>
          <h1 tabindex="-1" data-band-name>${esc(details.name || 'Your tournament')}</h1><p class="import-stage-lead">${esc(days)} · ${esc(state.sample ? 'Sample data' : state.file || `From ${sourceName(sourceDetails())}`)}</p></div>
          <dl>${count(plan.games.length, 'Game')}${plan.teams.length ? count(plan.teams.length, 'Team') : ''}${count(plan.divisions.length, 'Division')}${players ? count(players, 'Player') : ''}</dl></section>
      <div class="import-review">
        <div class="import-side">
          <form class="card import-card" data-import-form="save"><label class="field">Tournament name<input data-detail="name" maxlength="80" value="${esc(details.name)}"${invalid('name')}>${err('name')}</label>
            <div class="import-details"><label class="field">City<input data-detail="city" maxlength="60" value="${esc(details.city)}" placeholder="Optional"></label>
            <label class="field">Minutes per game<input data-detail="gameLen" type="number" min="10" max="240" value="${esc(details.gameLen)}"${invalid('gameLen')}>${err('gameLen')}</label></div>
            ${needsTies(plan) ? tieQuestion() : plan.places ? '<p class="import-order"><b>Pool standings</b>Teams are in the order Exposure Events gives them, with your tiebreakers already applied.</p>' : ''}
            ${err('save')}<button class="pri"${state.busy ? ' disabled' : ''}>${state.busy ? esc(state.busy) : state.tour ? 'Update tournament' : 'Import tournament'}</button></form>
          ${state.table && plan.teams.length && !account() ? `<section class="card import-card import-roster"><div><h2>Player names</h2><p class="muted">${esc(state.rosterNote || 'Optional. Add a file with team, player and jersey number.')}</p></div>
            <label class="btn">${icon('plus')}${state.rosterNote ? 'Choose another file' : 'Add rosters'}<input type="file" class="vh" data-import-file="roster" accept=".xlsx,.csv,.tsv,.txt"></label>${err('roster')}</section>` : ''}
        </div>
        <div class="import-main">
          ${state.tour ? changes(result.summary) : ''}
          ${state.nameless ? '<p class="warn">The team names are still hidden, so every game says TBD. They fill in when you update.</p>' : ''}${plan.issues.map(issue => `<p class="warn">${esc(issue)}</p>`).join('')}
          <section><header class="block-head"><h2>${state.all || games.length <= 4 ? 'Games' : 'First games'}</h2>${games.length > 4 ? `<button type="button" class="ghost" data-import="allGames" aria-expanded="${state.all}">${state.all ? 'Show fewer' : `Show all ${games.length}`}</button>` : ''}</header>
            <ul class="tiles">${shown.map(game => tile(plan, game)).join('')}</ul>
            ${bracket ? `<p class="muted">${plural(bracket, 'bracket game')} included. Teams that aren’t known yet fill in when you update.</p>` : ''}</section>
          ${plan.teams.length ? `<section><header class="block-head"><h2>Teams</h2></header><div class="card import-teams">${plan.divisions.map(division => {
            const teams = plan.teams.filter(team => team.division === division.key).sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true }));
            const list = `<ul>${teams.map(team => `<li>${crest(team.key, team.name)}<span>${esc(team.name)}</span></li>`).join('')}</ul>`, name = `${esc(division.name)} <small>${plural(teams.length, 'team')}</small>`;
            return plan.teams.length > 24 ? `<details class="division-${esc(division.key)}" data-keep-open><summary>${name}</summary>${list}</details>` : `<div><h3>${name}</h3>${list}</div>`; }).join('')}</div></section>` : ''}
          ${state.table && !isExposureTable(state.table) ? `<details class="import-fix" data-keep-open><summary>Something look wrong?</summary><p class="muted">Check which column in your file each one comes from.</p>${mapper(scheduleFields)}</details>` : ''}
        </div>
      </div>`;
    },

    // After an import: it worked, here it is, and here's what comes next.
    donePanel: () => {
      const { plan, details, done } = state, games = [...plan.games].sort((a, b) => (a.when || a.date).localeCompare(b.when || b.date));
      return arena({ look: 'finished', eyebrow: 'You’re all set', title: `${esc(details.name)} is in`, lead: esc([plural(plan.games.length, 'game'), plan.teams.length && plural(plan.teams.length, 'team')].filter(Boolean).join(' and ') + (plan.teams.length ? ', ready for scores and stats.' : ' on the schedule. The team names come next.')),
        body: `<button type="button" class="pri import-open" data-import="open" data-id="${esc(done)}">Open tournament${icon('right')}</button>
          <h2 class="import-next">What’s next</h2>${steps([...(plan.teams.length ? [] : [`<b>Fill in the team names</b>${state.table ? 'Export again after you apply credits' : 'Apply your credits in Exposure Events'}, then choose Update schedule.`]),
            '<b>On game day, open a game</b>Score it there, and the stats build as you go.' + (!state.table && account() ? ' The final score is sent to Exposure Events for you.' : ''), ...(plan.teams.length ? [`<b>If the schedule changes</b>${!state.table && account() ? 'Change it in Exposure Events. It updates here by itself' : `${state.table ? 'Export it again and choose' : 'Choose'} Update schedule. Games move`}, and your scores stay.`] : [])])}`,
        side: `<ul class="tiles import-ready">${games.slice(0, 3).map(game => tile(plan, game)).join('')}</ul>` });
    },
  };
  // One real value from the file says more than a heading: "Host (Lake Hawks)".
  const example = i => { const value = state.table.rows.map(row => String(row[i] ?? '').trim()).find(Boolean) || ''; return value ? ` (${value.length > 24 ? `${value.slice(0, 24)}…` : value})` : ''; };
  const mapper = fields => `<div class="import-map">${fields.map(field => `<label class="field">${esc(field.label)}<select data-column="${field.id}"><option value="">${fields === scheduleFields ? 'Not in this file' : 'Choose a column'}</option>${state.table.headings.map((name, i) => `<option value="${i}"${state.columns[field.id] === i ? ' selected' : ''}>${esc(name + example(i))}</option>`).join('')}</select></label>`).join('')}</div>`;
  // Only what the file didn't make clear. Everything else was worked out already.
  const askColumns = missing => arena({ title: 'One quick question', lead: `We read the rest of your file. Which column has ${esc(missing.length > 1 ? 'these' : `the ${missing[0].toLowerCase()}`)}?`, side: `<section class="card import-card">${mapper(scheduleFields.filter(field => missing.includes(field.label)))}</section>` });
  // A file that can't be used yet: what we did get, what to do, and the place to add the next one.
  function stopped(plan, problem) {
    // Read straight from the other system: there's no file to add, so check again.
    const again = `<button type="button" class="btn" data-import="event" data-id="${esc(state.event)}"${state.busy ? ' disabled' : ''}>${state.busy ? esc(state.busy) : 'Check again'}</button>${err('connect')}${err('event')}`;
    if (!state.table && plan.games.length && !namesHidden(plan)) return arena({ eyebrow: 'Exposure Events', title: 'This one is too long', lead: `<span role="alert">${esc(problem)}</span>`, side: `<div class="import-drop">${hoop()}${again}</div>` });
    // Connected, but no games came back. Almost always the schedule isn't published there yet.
    if (!state.table && !plan.games.length) return arena({ eyebrow: `Connected to ${esc(plan.name || 'your tournament')}`, title: 'Exposure is holding back the games', lead: `<span role="alert">${plan.published === false ? 'Your schedule isn’t published there yet.' : plan.published ? 'It says your schedule is published, but it sent no games.' : 'It sends games once your schedule is published.'}${plan.teams.length ? ` We can already see ${plural(plan.teams.length, 'team')}.` : ''}</span>`,
      body: steps([`<b>Publish the schedule</b>${path('Quick Publish', 'Schedule')} ${infoTip('Quick Publish is on your event’s Event Details page, once a game is scheduled. Publishing lets anyone see the schedule on Exposure Events.', 'About publishing')}`, '<b>Check again</b>Your games show up right here.']),
      side: `<div class="import-drop">${hoop('stuck')}${again.replace('class="btn"', 'class="pri"')}<span>Not ready to publish?</span><button type="button" class="btn" data-import="useFile">Upload the file instead</button></div>` });
    if (!namesHidden(plan)) return `${arena({ title: 'This file needs another look', lead: `<span role="alert">${esc(problem)}</span>`, side: picker('Excel or CSV') })}
      ${state.table && !plan.games.length ? `<div class="import-more"><details class="card import-fix" data-keep-open open><summary>Match the columns yourself</summary>${mapper(scheduleFields)}</details></div>` : ''}`;
    const games = [...plan.games].sort((a, b) => (a.when || a.date).localeCompare(b.when || b.date));
    const carryOn = '<button type="button" class="pri" data-import="nameless">Continue without names</button><span>They fill in when you update.</span>';
    return `${arena({ eyebrow: `${plural(plan.games.length, 'game')} found`, title: 'So close. The team names are hidden.', side: state.table ? picker('', '', carryOn) : `<div class="import-drop">${hoop('stuck')}${carryOn}${again}</div>`, lead: 'Bring the games in now and add the names later. Or get the names first:', body: steps([
        `<b>Apply your team credits</b>${path('Quick Publish', 'Credits')} ${infoTip('Quick Publish is on your event’s Event Details page. Exposure Events hides a team’s name until it has a credit. If you don’t have enough credits, Exposure asks you to buy them first.', 'Why names are hidden')}`, ...(state.table ? [`<b>Export it again</b>${exportPath()}`, '<b>Add the new file</b>The names fill in right here.'] : ['<b>Check again</b>The names fill in right here.'])]) })}
      <section class="import-found"><header class="block-head"><h2>What we already have</h2></header><ul class="tiles">${games.slice(0, 6).map(game => tile(plan, { ...game, homeText: 'Name hidden', awayText: 'Name hidden' }, 'nameless')).join('')}</ul>
        ${games.length > 6 ? `<p class="muted">And ${plural(games.length - 6, 'more game')}.</p>` : ''}</section>`;
  }
  function tile(plan, game, cls = '') {
    const team = side => { const found = plan.teams.find(item => item.key === game[side]); return { id: found?.key || '', name: found?.name || game[`${side}Text`], score: game.hs == null ? '' : game[side === 'home' ? 'hs' : 'as'] }; };
    const home = team('home'), away = team('away'), over = game.hs != null;
    return gameTile({ cls, home: home.id, away: away.id, first: { ...home, won: over && game.hs > game.as, lost: over && game.hs < game.as }, second: { ...away, won: over && game.as > game.hs, lost: over && game.as < game.hs }, over,
      top: `<b>${over ? 'Final' : game.when ? esc(clock(game.when.slice(11))) : 'Time TBD'}</b>`, lines: [esc(dayName(game.date)), esc([game.venue, game.court].filter(Boolean).join(' · '))],
      notes: plan.divisions.length > 1 || game.label ? `<small>${esc([plan.divisions.length > 1 ? plan.divisions.find(item => item.key === game.division)?.name : '', game.label].filter(Boolean).join(' · '))}</small>` : '' });
  }
  const sourceDetails = () => state.table ? { type: isExposureTable(state.table) ? 'exposure' : 'file', name: state.file, ...(isExposureTable(state.table) && tour()?.source?.event && !tour().source.sample ? { event: tour().source.event } : {}) } : { type: state.type, event: state.event, ...(state.sample ? { sample: true } : {}) };
  const preview = () => buildImport(state.plan, { tour: state.tour, records: S, details: state.details, source: sourceDetails(), sport: 'sport', now: now(), newId });
  function changes({ added, moved, changed, removed, kept, same }) {
    const facts = [[moved, 'moved'], [added, 'new'], [changed, 'updated'], [removed, 'removed'], [same, 'the same'], [kept, 'already played or started here, left alone']].filter(([count]) => count);
    return `<section class="card import-card"><h2>${moved + added + changed + removed ? 'What will change' : 'Games are up to date'}</h2><ul class="import-diff">${facts.map(([count, text]) => `<li><b>${count}</b> ${plural(count, 'game').replace(/^\d+ /, '')} ${text}</li>`).join('')}</ul></section>`;
  }

  function draw(focus) {
    if (!root?.isConnected) return;
    const panel = state.step === 'source' ? 'sourcePanel' : state.step === 'done' ? 'donePanel' : state.step === 'review' ? 'reviewPanel' : sources.find(source => source.id === state.type).panel;
    const opened = [...root.querySelectorAll('details[open]')].map(item => item.className);
    root.innerHTML = panels[panel]();
    for (const item of root.querySelectorAll('details')) if (opened.includes(item.className)) item.open = true;
    const target = state.error ? $('[aria-invalid]') || $('#import-error') : focus && $(focus);
    if (target) { if (!target.matches('input,select,button,a')) target.tabIndex = -1; target.focus({ preventScroll: !state.error }); }
  }
  const go = (step, patch = {}) => { Object.assign(state, { step, error: '', field: '', busy: '' }, patch); draw('h1'); scrollTo(0, 0); };
  const fail = (field, error) => { Object.assign(state, { error: typeof error === 'string' ? error : message(error), field, busy: '' }); draw(); };
  const tieQuestion = () => `<fieldset class="import-ties"${state.field === 'ties' ? ' aria-invalid="true" aria-describedby="import-error"' : ''}><legend>What decides a tie in the standings?</legend>
      ${[['h2h', 'Who won their game', 'Then point differential'], ['diff', 'Point differential', 'Points scored minus points allowed'], ['pa', 'Fewest points allowed', 'Then who won their game']].map(([rule, name, note]) => `<label class="opt"><input type="radio" name="ties" data-detail="tiebreakers" value="${rule}"${state.details.tiebreakers === rule ? ' checked' : ''}><span><b>${name}</b><small>${note}</small></span></label>`).join('')}
      <small>${state.table ? 'Your file' : 'Exposure Events'} doesn’t say, so the wrong team could be shown in first.</small>${err('ties')}</fieldset>`;
  function review(plan, patch = {}) {
    if (account()) plan = withoutNames(plan);
    const current = tour(), before = state.details;
    go('review', { plan, details: before || { name: current?.name || plan.name, city: current?.city || plan.city, gameLen: current?.gameLen || usualLength(plan), tiebreakers: current?.tiebreakers?.[0] }, ...patch });
  }

  function useTable(table, file) {
    if (!table || table.blank) throw new Error('This file has no rows under its headings.');
    if (isGrid(table)) throw new Error('This is one of Exposure’s grids. Go back to Scores, choose Export, then Default, and add that file.');
    table = inferColumns(table, today());
    const plan = scheduleFromTable(table, table.columns, today());
    if (isExposureTable(table)) plan.name = nameFromExport(file);
    return Object.assign(() => review(plan, { nameless: false, table, columns: { ...table.columns }, file, rosterNote: '', rosters: null, all: false, ...(state.tour ? {} : { details: { name: plan.name, city: plan.city, gameLen: usualLength(plan), tiebreakers: state.details?.tiebreakers } }) }), { plan });
  }
  async function chooseFile(kind, file) {
    if (!file) return;
    try {
      if (kind === 'schedule') {
        const mine = state;
        Object.assign(state, { given: { name: file.name, size: file.size }, busy: 'Reading…', error: '', field: '' }); draw();
        const show = useTable(await readTable(file), file.name);
        if (state !== mine) return;
        const { plan } = show, good = !planProblem(plan);
        state.given.note = `${plural(plan.games.length, 'game')}${namesHidden(plan) ? ', names hidden' : ' found'}`;
        // Nothing but net. A file that needs more work goes straight to what's missing.
        if (good && !calm()) {
          Object.assign(state, { busy: '', shot: true }); draw();
          await new Promise(done => setTimeout(done, 1000));
          if (state !== mine || !state.shot) return;
        }
        state.shot = false;
        show();
        return;
      }
      const table = await readTable(file, rosterFields);
      if (!('team' in table.columns) || !['name', 'last', 'first', 'number'].some(id => id in table.columns)) throw new Error('This file needs a column for the team and one for the player’s name or number.');
      state.rosters = table;
      applyRosters();
      go('review');
    } catch (error) { fail(kind === 'schedule' ? 'file' : 'roster', error); }
  }
  function applyRosters() {
    if (!state.rosters) return;
    const { players, matched, unknown, teams } = addRosters(state.plan, state.rosters);
    if (!matched) throw new Error('No team names in this file match the schedule. Check the spelling and try again.');
    state.plan = { ...state.plan, teams };
    state.rosterNote = `${plural(players, 'player')} on ${plural(matched, 'team')}.${unknown.length ? ` No match in the schedule for ${unknown.slice(0, 3).join(', ')}${unknown.length > 3 ? ` and ${unknown.length - 3} more` : ''}.` : ''}`;
  }

  async function ask(input) {
    let response, value;
    try { response = await fetch('/connect/exposure', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ...keys, ...input }) }); }
    catch { throw new Error('Can’t reach QuantaTracker. Check the connection and try again.'); }
    try { value = await response.json(); } catch { throw new Error('Connecting isn’t available here. Use a spreadsheet, or try the sample.'); }
    if (!response.ok) throw new Error(value.error || 'Exposure Events didn’t answer. Try again in a minute.');
    return value;
  }
  async function getEvent(id) {
    const mine = state;
    Object.assign(state, { event: id, busy: 'Importing…', error: '' }); draw();
    try {
      const plan = planFromExposure(await ask({ action: 'event', event: id }));
      if (state === mine) review(plan);
    } catch (error) { if (state === mine) fail(state.events ? 'event' : 'connect', error); }
  }
  async function connect() {
    const mine = state;
    for (const field of ['key', 'secret']) if (!keys[field].trim()) return fail(field, field === 'key' ? 'Paste your API key.' : 'Paste your secret key.');
    const known = tour()?.source;
    if (known?.type === 'exposure' && known.event && !known.sample) return getEvent(known.event);
    Object.assign(state, { busy: 'Connecting…', error: '' }); draw();
    try {
      const { events } = await ask({ action: 'events' });
      if (state === mine) go('setup', { events: events.sort((a, b) => (Date.parse(b.start) || 0) - (Date.parse(a.start) || 0)) });
    } catch (error) { if (state === mine) fail('connect', error); }
  }

  async function bringIn() {
    const { details } = state;
    if (!details.name.trim()) return fail('name', 'Enter a tournament name.');
    if (!Number.isInteger(+details.gameLen) || +details.gameLen < 10 || +details.gameLen > 240) return fail('gameLen', 'Enter 10 to 240 minutes.');
    if (needsTies(state.plan) && !details.tiebreakers) return fail('ties', 'Choose what decides a tie.');
    state.busy = 'Saving…'; draw();
    try {
      const { plan, tour: target } = state, source = sourceDetails();
      let result;
      await save((records, sport, extra) => {
        if (target && !records.tours[target]) throw new Error('This tournament is no longer available.');
        result = buildImport(plan, { tour: target, records, details, source, sport, now: now(), newId });
        return { ...extra, ...result.changes };
      });
      const used = state.event && !state.table && !state.sample ? { ...keys, event: state.event } : null;
      // A signed-in director connects once. After that the schedule updates by itself.
      if (used && account()) await keep(result.id, used).catch(error => toast(`The schedule is in, but it won’t update by itself yet. ${message(error)}`));
      if (target) { reset(); open(result.id); return toast('Tournament updated.'); }
      keys = { key: '', secret: '' };
      go('done', { done: result.id });
    } catch (error) {
      const text = message(error);
      fail('save', !state.tour && /already booked/.test(text) ? `${text} If you’ve already imported this tournament, open it and choose Update schedule.` : text);
    }
  }
  function reset(tournament = '') { state = fresh(tournament); keys = { key: '', secret: '' }; }

  function back() {
    if (state.step === 'review' && state.nameless) return go('review', { nameless: false });
    if (state.step === 'review') return go('setup', { given: null, plan: null, details: null, table: null, rosters: null, rosterNote: '', events: state.type === 'exposure' ? state.events : null, sample: false });
    if (state.step === 'setup' && state.events) return go('setup', { events: null });
    if (state.step === 'setup' && !state.tour) { keys = { key: '', secret: '' }; return go('source', { type: '' }); }
    const from = state.tour;
    reset();
    leave(from);
  }
  function download() {
    const link = document.createElement('a');
    link.href = URL.createObjectURL(new Blob(['\uFEFF' + sampleSchedule(today())], { type: 'text/csv' }));
    link.download = 'QuantaTracker-sample-schedule.csv';
    link.click();
    setTimeout(() => URL.revokeObjectURL(link.href), 1000);
  }

  function listen(node) {
    node.addEventListener('click', event => {
      const button = event.target.closest('[data-import]');
      if (!button) return;
      const { import: action, id } = button.dataset;
      if (action === 'back') back();
      if (action === 'allGames') { state.all = !state.all; draw('[data-import=allGames]'); }
      if (action === 'source') go('setup', { type: id });
      if (action === 'useFile') go('setup', { plan: null, details: null, events: null, given: null });
      if (action === 'nameless') go('review', { nameless: true });
      if (action === 'open') { reset(); open(id); }
      if (action === 'event' && !state.busy) getEvent(+id);
      if (action === 'sampleFile') download();
      if (action === 'sampleEvent') { Object.assign(state, { event: 0, sample: true }); review(planFromExposure(sampleExposure(today()))); }
      if (action === 'paste') {
        const text = $('[data-import-paste]').value;
        if (!text.trim()) return fail('paste', 'Paste your schedule first.');
        readTable(new Blob([text])).then(table => useTable(table, 'Pasted schedule')()).catch(error => fail('paste', error));
      }
    });
    node.addEventListener('change', event => {
      const { importFile, column } = event.target.dataset;
      if (importFile) chooseFile(importFile, event.target.files[0]);
      if (column) {
        if (event.target.value === '') delete state.columns[column]; else state.columns[column] = +event.target.value;
        // One column can't be two things.
        for (const id of Object.keys(state.columns)) if (id !== column && state.columns[id] === state.columns[column]) delete state.columns[id];
        state.plan = scheduleFromTable(state.table, state.columns, today());
        state.error = '';
        try { applyRosters(); } catch { state.rosters = null; state.rosterNote = ''; }
        draw(`[data-column="${column}"]`);
      }
    });
    node.addEventListener('input', event => {
      const { key, detail } = event.target.dataset;
      if (key) keys[key] = event.target.value;
      if (detail) state.details[detail] = event.target.value;
      if (detail === 'tiebreakers' && state.field === 'ties') { Object.assign(state, { error: '', field: '' }); draw(`[name=ties][value=${event.target.value}]`); }
      if (detail === 'name') $('[data-band-name]').textContent = event.target.value.trim() || 'Your tournament';
    });
    node.addEventListener('submit', event => {
      event.preventDefault();
      if (state.busy) return;
      if (event.target.dataset.importForm === 'save') bringIn(); else connect();
    });
    for (const kind of ['dragover', 'dragleave', 'drop']) node.addEventListener(kind, event => {
      const zone = event.target.closest('.import-drop');
      if (!zone) return;
      event.preventDefault();
      zone.classList.toggle('over', kind === 'dragover');
      if (kind === 'drop') chooseFile('schedule', event.dataTransfer.files[0]);
    });
  }
  return {
    // Start over, or start an update for a tournament that came from somewhere else.
    begin(tournament = '') {
      reset(tournament);
      const type = S.tours[tournament]?.source?.type;
      if (sources.some(source => source.id === type)) Object.assign(state, { step: 'setup', type });
    },
    mount(node) {
      if (node === root) return;
      root = node;
      listen(node);
      draw();
    },
  };
}
