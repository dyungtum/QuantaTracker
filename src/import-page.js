// The page that brings a tournament in from the system a director already uses. It draws itself, like Quick play, so a
// live score somewhere else never clears what someone has typed.
//
// To add a source: give it a row in `sources` with a panel that ends by calling review(plan). The review, the saving
// and later updates are shared.
import { addRosters, buildImport, isExposureTable, isGrid, missingColumns, nameFromExport, namesHidden, planFromExposure, planProblem, readTable, rosterFields, scheduleFields, scheduleFromTable, usualLength } from './imports.js';
import { sampleExposure, sampleSchedule } from './import-samples.js';

export const sources = [
  { id: 'file', name: 'Spreadsheet', hint: 'Excel or CSV. Works with almost any system.', icon: 'list', panel: 'filePanel' },
  { id: 'exposure', name: 'Exposure Events', hint: 'Upload the schedule it exports.', icon: 'share', panel: 'exposurePanel' },
];
export const sourceName = source => source?.type === 'file' ? 'your spreadsheet' : sources.find(item => item.id === source?.type)?.name || 'another system';

export function importPage({ S, esc, icon, infoTip, goIcon, dayName, clock, today, now, newId, save, toast, message, open, leave, canConnect = true }) {
  let root, state = fresh();
  function fresh(tour = '') { return { step: 'source', type: '', tour, plan: null, details: null, table: null, columns: null, file: '', rosterNote: '', events: null, event: null, sample: false, busy: '', error: '', field: '' }; }
  // Keys stay in this variable only. Leaving the page or reloading clears them.
  let keys = { key: '', secret: '' };
  const $ = selector => root.querySelector(selector);
  const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;
  const tour = () => S.tours[state.tour];
  const err = field => state.error && state.field === field ? `<span class="field-err" id="import-error" role="alert">${esc(state.error)}</span>` : '';
  const invalid = field => state.error && state.field === field ? ' aria-invalid="true" aria-describedby="import-error"' : '';
  const top = (title, lead = '') => `<button type="button" class="ghost import-back" data-import="back">${icon('right')}${state.step === 'source' || state.tour && state.step === 'setup' ? state.tour ? esc(tour()?.name || 'Tournament') : 'Tournaments' : 'Back'}</button>
    <div class="gd-heading"><h1 tabindex="-1">${title}</h1></div>${lead ? `<p class="muted import-lead">${lead}</p>` : ''}`;

  // Ends inside the box, so each source can add its own note.
  const picker = () => `<div class="import-drop"><b>${state.busy ? esc(state.busy) : '<span class="import-can-drop">Drop your file here</span>'}</b>
        <label class="pri">${icon('plus')}Choose a file<input type="file" class="vh" data-import-file="schedule" accept=".xlsx,.csv,.tsv,.txt"></label>`;
  const panels = {
    sourcePanel: () => `${top('Import a tournament', 'Keep running it where you do now. QuantaTracker adds the live scores and stats.')}
      <ul class="rows card import-sources">${sources.map(source => `<li><button type="button" class="row-open" data-import="source" data-id="${source.id}" aria-label="${esc(source.name)}"></button>
        <span class="with-icon"><i>${icon(source.icon)}</i><span><span class="who-name">${esc(source.name)}</span><span class="sub-line">${esc(source.hint)}</span></span></span><span class="row-end">${goIcon()}</span></li>`).join('')}</ul>
      <p class="muted">Use something else? Save its schedule as a spreadsheet and choose Spreadsheet.</p>`,

    filePanel: () => `${top(state.tour ? 'Update from a spreadsheet' : 'Choose your schedule')}
      <section class="card import-card">${picker()}
        <span class="muted">Excel (.xlsx) or CSV</span></div>${err('file')}
        <h2 class="import-needs">One row for each game ${infoTip('Column names don’t have to match these. You can fix any that QuantaTracker gets wrong on the next step.', 'About the columns')}</h2>
        <p class="muted"><b>Needed:</b> date, home team, away team. <b>Helpful:</b> time, division, pool, gym, court and game number.</p>
        <details data-keep-open class="import-paste"><summary>Paste it instead</summary><label class="field">Copy the cells in your spreadsheet, then paste them here<textarea rows="6" data-import-paste spellcheck="false"></textarea></label>
          <button type="button" class="btn" data-import="paste">Use this schedule</button>${err('paste')}</details>
        ${state.tour ? '' : `<button type="button" class="ghost import-sample" data-import="sampleFile">${icon('download')}Download a sample</button>`}</section>`,

    exposurePanel: () => state.events ? `${top('Choose a tournament')}
      ${state.events.length ? `<ul class="rows card">${state.events.map(event => `<li><button type="button" class="row-open" data-import="event" data-id="${esc(event.id)}" aria-label="${esc(event.name)}"${state.busy ? ' disabled' : ''}></button>
        <span><span class="who-name">${esc(event.name)}</span><span class="sub-line">${esc([event.start && event.end && event.start !== event.end ? `${event.start} to ${event.end}` : event.start, event.city].filter(Boolean).join(' · '))}</span></span>
        <span class="row-end">${state.busy && String(state.event) === String(event.id) ? `<span class="muted">${esc(state.busy)}</span>` : goIcon()}</span></li>`).join('')}</ul>` : '<section class="card"><p class="muted">There are no active tournaments on this account.</p></section>'}${err('event')}`
      : `${top(state.tour ? 'Update from Exposure Events' : 'Import from Exposure Events')}
      <section class="card import-card"><ol class="import-steps"><li>In Exposure Events, open your tournament and choose <b>Scores</b>.</li><li>Choose <b>Export</b>, then <b>Default</b>. ${infoTip('Default lists one game in each row. Full and Condensed are grids, so they can’t be read.', 'Why Default')}</li><li>Add that file here.</li></ol>
        ${picker()}<span class="muted">The Default export, a .csv file</span></div>${err('file')}
        ${state.tour && !tour()?.source?.sample ? '' : `<button type="button" class="ghost import-sample" data-import="sampleEvent"${state.busy ? ' disabled' : ''}>Try it with a sample</button>`}</section>
      ${canConnect ? `<details class="card import-connect" data-keep-open${tour()?.source?.event || ['key', 'secret', 'connect'].includes(state.field) ? ' open' : ''}><summary>Connect with keys instead</summary><form class="import-card" data-import-form="exposure" autocomplete="off">
        <p class="muted">In Exposure Events, open your dashboard and choose API. Copy both keys. ${infoTip('QuantaTracker uses the keys to read your schedule, then forgets them. They are never saved. It brings in team names, game times, player names and jersey numbers. Birthdays, addresses and phone numbers stay behind.', 'What happens to the keys')}</p>
        <label class="field">API key<input data-key="key" value="${esc(keys.key)}" autocomplete="off" autocapitalize="none" spellcheck="false"${invalid('key')}></label>${err('key')}
        <label class="field">Secret key<input data-key="secret" type="password" value="${esc(keys.secret)}" autocomplete="new-password"${invalid('secret')}></label>${err('secret')}
        ${err('connect')}
        <div class="row"><button class="pri"${state.busy ? ' disabled' : ''}>${state.busy ? esc(state.busy) : state.tour && tour()?.source?.event ? 'Get the latest schedule' : 'Find my tournaments'}</button></div></form></details>` : ''}`,

    reviewPanel: () => {
      const { plan, details } = state, problem = planProblem(plan), result = problem ? null : preview(), missing = state.table ? missingColumns(state.columns) : [];
      const players = plan.teams.reduce((sum, team) => sum + (team.roster?.length || 0), 0), bracket = plan.games.filter(game => game.bracket).length;
      const fact = (label, value) => `<div><dt>${label}</dt><dd>${value}</dd></div>`;
      return `${top(state.tour ? `Update ${esc(tour()?.name || 'tournament')}` : 'Check your tournament')}
      ${state.sample ? '<p class="muted import-lead">This is sample data in the same format Exposure Events uses.</p>' : ''}
      ${missing.length || problem ? '' : state.tour ? changes(result.summary) : `<dl class="import-counts card">${fact('Divisions', plan.divisions.length)}${fact('Teams', plan.teams.length)}${fact('Games', plan.games.length)}${fact('Players', players)}</dl>`}
      ${problem && !missing.length ? `<p class="alert" role="alert">${esc(problem)}</p>` : ''}
      ${state.table ? `<details class="card import-columns" data-keep-open${missing.length || problem && !namesHidden(plan) ? ' open' : ''}><summary>Columns</summary>
        ${missing.length ? `<p class="field-err" role="alert">Choose the column for ${esc(missing.join(' and ').toLowerCase())}.</p>` : ''}
        <div class="import-map">${scheduleFields.map(field => `<label class="field">${esc(field.label)}<select data-column="${field.id}"><option value="">Not in this file</option>${state.table.headings.map((name, i) => `<option value="${i}"${state.columns[field.id] === i ? ' selected' : ''}>${esc(name)}</option>`).join('')}</select></label>`).join('')}</div></details>` : ''}
      ${problem || missing.length ? '' : `${plan.issues.map(issue => `<p class="warn">${esc(issue)}</p>`).join('')}
      <section class="card import-card"><h2>First games</h2><ul class="rows import-games">${[...plan.games].sort((a, b) => (a.when || a.date).localeCompare(b.when || b.date)).slice(0, 5).map(game => {
        const name = side => esc(plan.teams.find(team => team.key === game[side])?.name || game[`${side}Text`]);
        return `<li><span><span class="who-name">${name('home')} vs ${name('away')}</span><span class="sub-line">${esc([plan.divisions.length > 1 ? plan.divisions.find(item => item.key === game.division)?.name : '', game.venue, game.court].filter(Boolean).join(' · ') || 'Court not set')}</span></span><span class="row-end num">${esc(dayName(game.date))}<br>${game.when ? esc(clock(game.when.slice(11))) : 'Time not set'}</span></li>`; }).join('')}</ul>
        ${bracket ? `<p class="muted">Includes ${plural(bracket, 'bracket game')}. Teams that aren’t known yet fill in when you update.</p>` : ''}</section>
      ${state.table ? `<section class="card import-card import-roster"><div class="row sp"><div><h2>Rosters <small>Optional</small></h2><p class="muted">${esc(state.rosterNote || 'A second file with team, player name and jersey number.')}</p></div>
        <label class="btn">${icon('plus')}${state.rosterNote ? 'Choose another' : 'Add rosters'}<input type="file" class="vh" data-import-file="roster" accept=".xlsx,.csv,.tsv,.txt"></label></div>${err('roster')}</section>` : ''}
      <form class="card import-card" data-import-form="save"><div class="import-details"><label class="field">Tournament name<input data-detail="name" maxlength="80" value="${esc(details.name)}"${invalid('name')}>${err('name')}</label>
        <label class="field">City<input data-detail="city" maxlength="60" value="${esc(details.city)}"></label>
        <label class="field">Minutes per game<input data-detail="gameLen" type="number" min="10" max="240" value="${esc(details.gameLen)}"${invalid('gameLen')}>${err('gameLen')}</label></div>
        ${err('save')}<div class="row end"><button class="pri"${state.busy ? ' disabled' : ''}>${state.busy ? esc(state.busy) : state.tour ? 'Update tournament' : 'Import tournament'}</button></div></form>`}`;
    },
  };
  // An Exposure file counts as Exposure whichever way it came in. A tournament that was connected with keys stays connected.
  const sourceDetails = () => state.table ? { type: isExposureTable(state.table) ? 'exposure' : 'file', name: state.file, ...(isExposureTable(state.table) && tour()?.source?.event && !tour().source.sample ? { event: tour().source.event } : {}) } : { type: state.type, event: state.event, ...(state.sample ? { sample: true } : {}) };
  const preview = () => buildImport(state.plan, { tour: state.tour, records: S, details: state.details, source: sourceDetails(), sport: 'sport', now: now(), newId });
  function changes({ added, moved, changed, removed, kept, same }) {
    const facts = [[moved, 'moved'], [added, 'new'], [changed, 'updated'], [removed, 'removed'], [same, 'the same'], [kept, 'already played or started here, left alone']].filter(([count]) => count);
    return `<section class="card import-card"><h2>${moved + added + changed + removed ? 'What will change' : 'Games are up to date'}</h2><ul class="import-diff">${facts.map(([count, text]) => `<li><b>${count}</b> ${plural(count, 'game').replace(/^\d+ /, '')} ${text}</li>`).join('')}</ul></section>`;
  }

  function draw(focus) {
    if (!root?.isConnected) return;
    const panel = state.step === 'source' ? 'sourcePanel' : state.step === 'review' ? 'reviewPanel' : sources.find(source => source.id === state.type).panel;
    const opened = [...root.querySelectorAll('details[open]')].map(item => item.className);
    root.innerHTML = panels[panel]();
    for (const item of root.querySelectorAll('details')) if (opened.includes(item.className)) item.open = true;
    const target = state.error ? $('[aria-invalid]') || $('#import-error') : focus && $(focus);
    if (target) { if (!target.matches('input,select,button,a')) target.tabIndex = -1; target.focus({ preventScroll: !state.error }); }
  }
  const go = (step, patch = {}) => { Object.assign(state, { step, error: '', field: '', busy: '' }, patch); draw('h1'); scrollTo(0, 0); };
  const fail = (field, error) => { Object.assign(state, { error: typeof error === 'string' ? error : message(error), field, busy: '' }); draw(); };
  function review(plan, patch = {}) {
    const current = tour(), before = state.details;
    go('review', { plan, details: before || { name: current?.name || plan.name, city: current?.city || plan.city, gameLen: current?.gameLen || usualLength(plan) }, ...patch });
  }

  function useTable(table, file) {
    if (!table || table.blank) throw new Error('This file has no rows under its headings.');
    if (isGrid(table)) throw new Error('This is one of Exposure’s grids. Go back to Scores, choose Export, then Default, and add that file.');
    const plan = scheduleFromTable(table, table.columns, today());
    if (isExposureTable(table)) plan.name = nameFromExport(file);
    review(plan, { table, columns: { ...table.columns }, file, rosterNote: '' });
  }
  async function chooseFile(kind, file) {
    if (!file) return;
    try {
      if (kind === 'schedule') {
        state.busy = 'Reading…'; draw();
        useTable(await readTable(file), file.name);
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
    state.busy = 'Saving…'; draw();
    try {
      const { plan, tour: target } = state, source = sourceDetails();
      let result;
      await save((records, sport, extra) => {
        if (target && !records.tours[target]) throw new Error('This tournament is no longer available.');
        result = buildImport(plan, { tour: target, records, details, source, sport, now: now(), newId });
        return { ...extra, ...result.changes };
      });
      reset();
      open(result.id);
      toast(target ? 'Tournament updated.' : 'Tournament imported.');
    } catch (error) {
      const text = message(error);
      fail('save', !state.tour && /already booked/.test(text) ? `${text} If you’ve already imported this tournament, open it and choose Update schedule.` : text);
    }
  }
  function reset(tournament = '') { state = fresh(tournament); keys = { key: '', secret: '' }; }

  function back() {
    if (state.step === 'review') return go('setup', { plan: null, details: null, table: null, rosters: null, rosterNote: '', events: state.type === 'exposure' ? state.events : null, sample: false });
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
      if (action === 'source') go('setup', { type: id });
      if (action === 'event') getEvent(+id);
      if (action === 'sampleFile') download();
      if (action === 'sampleEvent') { Object.assign(state, { event: 0, sample: true }); review(planFromExposure(sampleExposure(today()))); }
      if (action === 'paste') {
        const text = $('[data-import-paste]').value;
        if (!text.trim()) return fail('paste', 'Paste your schedule first.');
        readTable(new Blob([text])).then(table => useTable(table, 'Pasted schedule')).catch(error => fail('paste', error));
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
