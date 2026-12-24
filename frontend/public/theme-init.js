// Apply the saved (or system) theme before first paint so there is no flash.
// A separate file (not inline) so the strict CSP `script-src 'self'` allows it.
(function () {
  try {
    var saved = localStorage.getItem('rankone-theme');
    var dark =
      saved === 'dark' ||
      ((!saved || saved === 'system') && matchMedia('(prefers-color-scheme: dark)').matches);
    document.documentElement.classList.toggle('dark', dark);
  } catch (e) {
    // Storage blocked (private mode, policy): keep the default light theme.
  }
})();
