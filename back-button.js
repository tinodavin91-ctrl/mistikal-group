document.querySelectorAll('[data-history-back]').forEach(function (button) {
  button.addEventListener('click', function (event) {
    const referrer = document.referrer;
    if (!referrer || window.history.length <= 1) return;

    const previousPage = new URL(referrer);
    if (previousPage.origin !== window.location.origin) return;

    event.preventDefault();
    window.history.back();
  });
});
