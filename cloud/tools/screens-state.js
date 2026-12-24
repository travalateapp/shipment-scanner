/* Self-updating screens: read by the Android app (android-shared/) and by the check before each install (tools/page-opens.sh). */
(function () {
  var wrong = '';
  window.addEventListener('error', function (e) { if (!wrong && e.message && e.message !== 'Script error.') wrong = String(e.message).replace(/["\\\n]/g, ' ').slice(0, 120); });
  /* 'ok' = the page is there and ready, 'error: …' = it broke while starting, 'wait' = not ready yet */
  window.screensState = function () {
    if (wrong) return 'error: ' + wrong;
    return typeof window.appBack === 'function' && document.body && document.body.innerText.trim().length > 10 ? 'ok' : 'wait';
  };
  /* Something typed that is not saved yet? Then newer screens wait. */
  window.screensBusy = function () {
    return Array.prototype.some.call(document.querySelectorAll('input,textarea,select,[contenteditable="true"]'), function (x) {
      if (!x.offsetParent || /^(checkbox|radio|button|submit|date|month|search|hidden)$/.test(x.type || '')) return false;
      if (x === document.activeElement) return true;
      return x.tagName === 'SELECT' ? false : x.isContentEditable ? !!x.textContent.trim() : x.value !== x.defaultValue;
    });
  };
})();
