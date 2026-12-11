(function () {
  'use strict';

  const toggle = document.querySelector('[data-business-drawer-toggle]');
  const drawer = toggle && document.getElementById(toggle.getAttribute('aria-controls'));
  const backdrop = document.querySelector('[data-business-drawer-backdrop]');
  const closeButton = drawer && drawer.querySelector('[data-business-drawer-close]');

  if (!toggle || !drawer || !backdrop || !closeButton) return;

  const mobileViewport = window.matchMedia('(max-width: 760px)');
  let closeTimer = 0;

  function focusableItems() {
    return Array.from(drawer.querySelectorAll(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter((element) => !element.hidden && element.getAttribute('aria-hidden') !== 'true');
  }

  function closeDrawer(restoreFocus) {
    window.clearTimeout(closeTimer);
    drawer.classList.remove('is-open');
    toggle.setAttribute('aria-expanded', 'false');
    backdrop.hidden = true;
    document.body.classList.remove('business-drawer-open');

    if (mobileViewport.matches) {
      closeTimer = window.setTimeout(() => {
        if (mobileViewport.matches && !drawer.classList.contains('is-open')) drawer.hidden = true;
      }, 180);
    }

    if (restoreFocus) toggle.focus();
  }

  function syncViewport() {
    window.clearTimeout(closeTimer);
    drawer.classList.remove('is-open');
    backdrop.hidden = true;
    toggle.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('business-drawer-open');
    drawer.hidden = mobileViewport.matches;
  }

  toggle.addEventListener('click', () => {
    if (!mobileViewport.matches) return;
    window.clearTimeout(closeTimer);
    drawer.hidden = false;
    backdrop.hidden = false;
    document.body.classList.add('business-drawer-open');
    toggle.setAttribute('aria-expanded', 'true');
    window.requestAnimationFrame(() => {
      drawer.classList.add('is-open');
      window.requestAnimationFrame(() => closeButton.focus());
    });
  });

  closeButton.addEventListener('click', () => closeDrawer(true));
  backdrop.addEventListener('click', () => closeDrawer(true));

  drawer.addEventListener('click', (event) => {
    if (!mobileViewport.matches || !drawer.classList.contains('is-open')) return;
    const target = event.target.closest('a, button');
    if (!target || target === closeButton || target.disabled) return;
    closeDrawer(true);
  });

  document.addEventListener('keydown', (event) => {
    if (!drawer.classList.contains('is-open')) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      closeDrawer(true);
      return;
    }

    if (event.key !== 'Tab') return;
    const items = focusableItems();
    if (!items.length) {
      event.preventDefault();
      closeButton.focus();
      return;
    }

    const first = items[0];
    const last = items[items.length - 1];
    if (event.shiftKey && (document.activeElement === first || !drawer.contains(document.activeElement))) {
      event.preventDefault();
      last.focus();
    } else if (!event.shiftKey && (document.activeElement === last || !drawer.contains(document.activeElement))) {
      event.preventDefault();
      first.focus();
    }
  });

  if (mobileViewport.addEventListener) {
    mobileViewport.addEventListener('change', syncViewport);
  } else {
    mobileViewport.addListener(syncViewport);
  }
  window.addEventListener('resize', syncViewport);
  syncViewport();
})();
