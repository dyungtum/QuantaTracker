// Run before app modules read local drafts, preferences or the offline scoring library.
// Migrate only this app's keys. If storage is full, keep the original intact.
for (const area of ['localStorage', 'sessionStorage']) {
  try {
    const store = window[area];
    for (const key of Object.keys(store)) {
      if (!/^fieldhouse-(prototype-ui|prototype-draft|view|tournament-draft|registration-draft:.*|demo-session|following:.*|selected-game|history-game|session-ended|linked|quick|quick-setup)$/.test(key)) continue;
      const next = key.replace(/^fieldhouse-/, 'quantatracker-');
      const value = store.getItem(key);
      if (value !== null && store.getItem(next) === null) {
        try { store.setItem(next, value); } catch { continue; }
      }
      if (store.getItem(next) === value) store.removeItem(key);
    }
  } catch { /* Restricted storage still permits a guest visit. */ }
}

// Show the reload panel when the app script can't be fetched, or stops before the first screen is drawn.
function startupFailed() {
    const loading = document.querySelector('#main .gd-loading');
    if (!loading) return;
    loading.replaceWith(document.getElementById('startup-failure').content.cloneNode(true));
    document.getElementById('startup-error-title').focus({ preventScroll: true });
}
addEventListener('error', event => {
    if (event.target === window || event.target.matches?.('[data-quantatracker-app]')) startupFailed();
  }, true);
