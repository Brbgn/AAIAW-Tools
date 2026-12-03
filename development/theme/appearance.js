(() => {
  'use strict';
  const root = document.documentElement;
  const key = 'aaiaw.appearance.v1';
  const system = window.matchMedia('(prefers-color-scheme: dark)');
  const valid = value => value === 'dark' || value === 'light';
  let preference;
  try { preference = localStorage.getItem(key); } catch { /* Local files may block storage. */ }
  function apply() {
    const theme = valid(preference) ? preference : system.matches ? 'dark' : 'light';
    root.dataset.aaiawTheme = theme;
    const button = document.getElementById('aaiaw-theme');
    if (button) {
      button.textContent = theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme';
      button.hidden = false;
    }
  }
  apply();
  document.addEventListener('DOMContentLoaded', () => {
    apply();
    document.getElementById('aaiaw-theme')?.addEventListener('click', () => {
      preference = root.dataset.aaiawTheme === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(key, preference); } catch { /* The switch still works on this page. */ }
      apply();
    });
  });
  system.addEventListener('change', () => { if (!valid(preference)) apply(); });
  window.addEventListener('storage', event => {
    if (event.key === key || event.key === null) {
      preference = event.key === key ? event.newValue : null;
      apply();
    }
  });
})();
