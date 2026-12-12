(function () {
  'use strict';

  const drawer = document.querySelector('[data-provider-drawer]');
  const drawerToggle = document.querySelector('[data-provider-nav-toggle]');
  const drawerClose = document.querySelector('[data-provider-nav-close]');
  const drawerBackdrop = document.querySelector('[data-provider-nav-backdrop]');
  if (!drawer || !drawerToggle || !drawerClose || !drawerBackdrop) {
    throw new Error('Diagnostics workspace navigation controls are missing.');
  }

  const mobileViewport = window.matchMedia('(max-width: 760px)');
  let drawerCloseTimer = 0;

  function closeDrawer(restoreFocus) {
    window.clearTimeout(drawerCloseTimer);
    drawer.classList.remove('is-open');
    drawerToggle.setAttribute('aria-expanded', 'false');
    drawerBackdrop.hidden = true;
    document.body.classList.remove('provider-drawer-open');

    if (mobileViewport.matches) {
      drawerCloseTimer = window.setTimeout(function () {
        if (mobileViewport.matches && !drawer.classList.contains('is-open')) drawer.hidden = true;
      }, 180);
    }

    if (restoreFocus) drawerToggle.focus();
  }

  function syncDrawerViewport() {
    window.clearTimeout(drawerCloseTimer);
    drawer.classList.remove('is-open');
    drawerBackdrop.hidden = true;
    drawerToggle.setAttribute('aria-expanded', 'false');
    document.body.classList.remove('provider-drawer-open');
    drawer.hidden = mobileViewport.matches;
  }

  function drawerFocusables() {
    return Array.from(drawer.querySelectorAll(
      'a[href], button:not([disabled]), [tabindex]:not([tabindex="-1"])'
    )).filter(function (element) {
      return !element.hidden && element.getAttribute('aria-hidden') !== 'true';
    });
  }

  drawerToggle.addEventListener('click', function () {
    if (!mobileViewport.matches) return;
    window.clearTimeout(drawerCloseTimer);
    drawer.hidden = false;
    drawerBackdrop.hidden = false;
    document.body.classList.add('provider-drawer-open');
    drawerToggle.setAttribute('aria-expanded', 'true');
    window.requestAnimationFrame(function () {
      drawer.classList.add('is-open');
      window.requestAnimationFrame(function () {
        drawerClose.focus();
      });
    });
  });

  drawerClose.addEventListener('click', function () {
    closeDrawer(true);
  });

  drawerBackdrop.addEventListener('click', function () {
    closeDrawer(true);
  });

  drawer.addEventListener('click', function (event) {
    if (!mobileViewport.matches || !drawer.classList.contains('is-open')) return;
    const target = event.target.closest('a, button');
    if (!target || target === drawerClose || target.disabled) return;
    closeDrawer(true);
  });

  document.addEventListener('keydown', function (event) {
    if (!drawer.classList.contains('is-open')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      closeDrawer(true);
      return;
    }
    if (event.key !== 'Tab') return;

    const items = drawerFocusables();
    if (!items.length) {
      event.preventDefault();
      drawerClose.focus();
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

  if (mobileViewport.addEventListener) mobileViewport.addEventListener('change', syncDrawerViewport);
  else mobileViewport.addListener(syncDrawerViewport);
  window.addEventListener('resize', syncDrawerViewport);
  syncDrawerViewport();

  const settingsForm = document.getElementById('labWorkspaceSettingsForm');
  if (settingsForm) {
    const feedback = document.getElementById('labSettingsFeedback');
    const openingDays = Array.from(settingsForm.querySelectorAll('input[name="openingDays"]'));

    function showPreviewStatus() {
      feedback.textContent = 'Preview updated. Changes are not saved.';
    }

    settingsForm.addEventListener('input', showPreviewStatus);
    settingsForm.addEventListener('change', showPreviewStatus);
    settingsForm.querySelectorAll('[data-opening-preset]').forEach(function (button) {
      button.addEventListener('click', function () {
        const preset = button.dataset.openingPreset;
        openingDays.forEach(function (input) {
          const day = Number(input.value);
          input.checked = preset === 'everyday' ||
            (preset === 'weekdays' && day >= 1 && day <= 5);
        });
        showPreviewStatus();
      });
    });
  }

  function setupEntryForm(formId, feedbackId) {
    const form = document.getElementById(formId);
    if (!form) return;

    const feedback = document.getElementById(feedbackId);
    const tagEditors = Array.from(form.querySelectorAll('[data-tag-input]'));

    tagEditors.forEach(function (editor) {
      const input = editor.querySelector('[data-tag-entry]');
      const addButton = editor.querySelector('[data-tag-add]');
      const tagList = editor.querySelector('[data-tag-list]');
      const tagFeedback = editor.querySelector('[data-tag-feedback]');

      function addTags() {
        const values = input.value.split(',').map(function (value) {
          return value.trim();
        }).filter(Boolean);

        if (!values.length) {
          tagFeedback.textContent = 'Type a tag before adding it.';
          input.focus();
          return;
        }

        let addedCount = 0;
        values.forEach(function (value) {
          const exists = Array.from(tagList.querySelectorAll('.lab-tag-chip > span')).some(function (tag) {
            return tag.textContent.toLowerCase() === value.toLowerCase();
          });
          if (exists) return;

          const item = document.createElement('li');
          const text = document.createElement('span');
          const removeButton = document.createElement('button');
          item.className = 'lab-tag-chip';
          text.textContent = value;
          removeButton.type = 'button';
          removeButton.setAttribute('aria-label', 'Remove ' + value);
          removeButton.textContent = 'x';
          removeButton.addEventListener('click', function () {
            item.remove();
            tagFeedback.textContent = 'Tag removed. Tags remain in this unsaved form only.';
            feedback.textContent = 'Draft updated on this page only; it has not been saved.';
          });
          item.append(text, removeButton);
          tagList.appendChild(item);
          addedCount += 1;
        });

        input.value = '';
        tagFeedback.textContent = addedCount
          ? addedCount + (addedCount === 1 ? ' tag added. ' : ' tags added. ') + 'Tags remain in this unsaved form only.'
          : 'Those tags are already listed.';
        feedback.textContent = 'Draft updated on this page only; it has not been saved.';
      }

      addButton.addEventListener('click', addTags);
      input.addEventListener('keydown', function (event) {
        if (event.key !== 'Enter') return;
        event.preventDefault();
        addTags();
      });
    });

    form.addEventListener('input', function () {
      feedback.textContent = 'Draft updated on this page only; it has not been saved.';
    });
    form.addEventListener('change', function () {
      feedback.textContent = 'Draft updated on this page only; it has not been saved.';
    });
    form.addEventListener('submit', function (event) {
      event.preventDefault();
      feedback.textContent = 'Backend not connected. Nothing was saved.';
    });
    form.addEventListener('reset', function () {
      tagEditors.forEach(function (editor) {
        editor.querySelector('[data-tag-list]').textContent = '';
        editor.querySelector('[data-tag-feedback]').textContent = 'Press Enter or Add tag. Tags remain in this unsaved form only.';
      });
      feedback.textContent = 'Form cleared. Nothing was saved.';
    });
  }

  setupEntryForm('labOrderEntryForm', 'orderEntryFeedback');
  setupEntryForm('labSampleEntryForm', 'sampleEntryFeedback');
}());
