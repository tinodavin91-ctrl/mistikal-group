(function (global) {
  'use strict';

  function init() {
    const storageKey = 'mistikal_delivery';
    const summaryTargets = Array.from(document.querySelectorAll('[data-delivery-summary]'));
    const overlay = document.createElement('div');
    overlay.className = 'store-cart-overlay retail-delivery-overlay';
    overlay.id = 'deliveryOverlay';
    overlay.hidden = true;
    overlay.innerHTML = [
      '<section class="store-cart-panel retail-delivery-dialog" role="dialog" aria-modal="true" aria-labelledby="deliveryDialogTitle" tabindex="-1">',
      '<h2 id="deliveryDialogTitle">Where should we deliver?</h2>',
      '<form id="deliveryForm">',
      '<label for="deliveryFullName">Full name</label>',
      '<input id="deliveryFullName" name="fullName" type="text" autocomplete="name" required>',
      '<label for="deliveryPhone">Phone number</label>',
      '<input id="deliveryPhone" name="phone" type="tel" autocomplete="tel" required>',
      '<label for="deliveryAreaTown">Area / town</label>',
      '<input id="deliveryAreaTown" name="areaTown" type="text" autocomplete="address-level2" required>',
      '<label for="deliveryStreet">Street or landmark</label>',
      '<input id="deliveryStreet" name="street" type="text" autocomplete="street-address" required>',
      '<label for="deliveryNote">Delivery note (optional)</label>',
      '<textarea id="deliveryNote" name="note" rows="2"></textarea>',
      '<button id="useCurrentLocation" type="button">Use my current location</button>',
      '<p id="deliveryLocationStatus" role="status" aria-live="polite"></p>',
      '<p id="deliveryFormStatus" role="status" aria-live="polite"></p>',
      '<div class="retail-dialog-actions">',
      '<button type="submit">Save</button>',
      '<button id="cancelDelivery" type="button">Cancel</button>',
      '</div>',
      '</form>',
      '</section>'
    ].join('');
    document.body.appendChild(overlay);

    const form = overlay.querySelector('#deliveryForm');
    const dialog = overlay.querySelector('.retail-delivery-dialog');
    const locationStatus = overlay.querySelector('#deliveryLocationStatus');
    const formStatus = overlay.querySelector('#deliveryFormStatus');
    let savedDetails = null;
    let coordinates = null;
    let returnFocus = null;
    let storageStatusMessage = '';

    function normalizeDetails(details) {
      const requiredFields = ['fullName', 'phone', 'areaTown', 'street'];
      if (!details || requiredFields.some(function (field) {
        return typeof details[field] !== 'string' || !details[field].trim();
      }) || (details.note !== undefined && typeof details.note !== 'string')) {
        return null;
      }
      return {
        fullName: details.fullName.trim(),
        phone: details.phone.trim(),
        areaTown: details.areaTown.trim(),
        street: details.street.trim(),
        note: typeof details.note === 'string' ? details.note.trim() : '',
        location: details.location && Number.isFinite(details.location.latitude) && Number.isFinite(details.location.longitude)
          ? { latitude: details.location.latitude, longitude: details.location.longitude }
          : null
      };
    }

    function loadDetails() {
      let stored;
      try {
        stored = global.localStorage.getItem(storageKey);
      } catch (error) {
        storageStatusMessage = 'Saved delivery details could not be loaded. Please enter them again.';
        return null;
      }
      if (!stored) return null;

      let parsed;
      try {
        parsed = JSON.parse(stored);
      } catch (error) {
        clearInvalidStoredDetails();
        return null;
      }

      const details = normalizeDetails(parsed);
      if (details) return details;
      clearInvalidStoredDetails();
      return null;
    }

    function clearInvalidStoredDetails() {
      storageStatusMessage = 'Saved delivery details could not be read. Please enter them again.';
      try {
        global.localStorage.removeItem(storageKey);
      } catch (error) {
        storageStatusMessage = 'Saved delivery details were invalid and could not be cleared.';
      }
    }

    function formatSummary(details) {
      if (!details) return '';
      return [
        details.fullName,
        details.phone,
        details.areaTown,
        details.street,
        details.note,
        details.location
          ? 'Coordinates: ' + details.location.latitude + ', ' + details.location.longitude
          : ''
      ].filter(Boolean).join('\n');
    }

    function renderSummary() {
      summaryTargets.forEach(function (target) {
        let section = target.querySelector('.retail-delivery-summary');
        if (!section) {
          section = document.createElement('section');
          section.className = 'retail-delivery-summary';
          section.setAttribute('aria-labelledby', 'deliverySummaryTitle');

          const heading = document.createElement('h3');
          heading.id = 'deliverySummaryTitle';
          heading.textContent = 'Delivery details';

          const text = document.createElement('p');
          text.className = 'delivery-summary-text';

          const storageStatus = document.createElement('p');
          storageStatus.className = 'delivery-storage-status';
          storageStatus.setAttribute('role', 'status');
          storageStatus.setAttribute('aria-live', 'polite');

          const editButton = document.createElement('button');
          editButton.type = 'button';
          editButton.dataset.deliveryOpen = '';
          section.append(heading, text, storageStatus, editButton);
          target.appendChild(section);
        }

        section.querySelector('.delivery-summary-text').textContent =
          savedDetails ? formatSummary(savedDetails) : 'No delivery details saved.';
        section.querySelector('.delivery-storage-status').textContent = storageStatusMessage;
        section.querySelector('[data-delivery-open]').textContent =
          savedDetails ? 'Edit delivery details' : 'Add delivery details';
      });
    }

    function open(trigger, message) {
      returnFocus = trigger || document.activeElement;
      const details = savedDetails || {};
      form.elements.fullName.value = details.fullName || '';
      form.elements.phone.value = details.phone || '';
      form.elements.areaTown.value = details.areaTown || '';
      form.elements.street.value = details.street || '';
      form.elements.note.value = details.note || '';
      coordinates = details.location || null;
      locationStatus.textContent = '';
      formStatus.textContent = message || '';
      overlay.hidden = false;
      document.body.classList.add('mistikal-delivery-open');
      form.elements.fullName.focus();
    }

    function close() {
      overlay.hidden = true;
      document.body.classList.remove('mistikal-delivery-open');
      if (returnFocus && returnFocus.isConnected) returnFocus.focus();
    }

    function focusFirstOrLast(event) {
      const focusable = Array.from(dialog.querySelectorAll(
        'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled)'
      ));
      if (!focusable.length) {
        event.preventDefault();
        dialog.focus();
        return;
      }
      if (event.shiftKey && (document.activeElement === focusable[0] || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        focusable[focusable.length - 1].focus();
      } else if (!event.shiftKey && (document.activeElement === focusable[focusable.length - 1] || !dialog.contains(document.activeElement))) {
        event.preventDefault();
        focusable[0].focus();
      }
    }

    function save() {
      const values = new FormData(form);
      savedDetails = normalizeDetails({
        fullName: String(values.get('fullName') || ''),
        phone: String(values.get('phone') || ''),
        areaTown: String(values.get('areaTown') || ''),
        street: String(values.get('street') || ''),
        note: String(values.get('note') || ''),
        location: coordinates
      });
      if (!savedDetails) {
        formStatus.textContent = 'Please complete all required delivery details.';
        return;
      }

      storageStatusMessage = 'Delivery details saved.';
      try {
        global.localStorage.setItem(storageKey, JSON.stringify(savedDetails));
      } catch (error) {
        storageStatusMessage = 'Details are saved for this visit, but could not be stored for next time.';
      }
      renderSummary();
      global.dispatchEvent(new global.CustomEvent('mistikal-delivery-change', {
        detail: { delivery: Object.assign({}, savedDetails) }
      }));
      close();
    }

    savedDetails = loadDetails();
    renderSummary();

    document.addEventListener('click', function (event) {
      const trigger = event.target.closest('[data-delivery-open]');
      if (trigger) {
        event.preventDefault();
        open(trigger);
      }
    });

    overlay.querySelector('#cancelDelivery').addEventListener('click', close);
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) close();
    });

    overlay.querySelector('#useCurrentLocation').addEventListener('click', function () {
      if (!global.navigator.geolocation) {
        locationStatus.textContent = 'Location is unavailable in this browser. Please enter your delivery details manually.';
        return;
      }
      locationStatus.textContent = 'Finding your location...';
      try {
        global.navigator.geolocation.getCurrentPosition(function (position) {
          coordinates = {
            latitude: position.coords.latitude,
            longitude: position.coords.longitude
          };
          locationStatus.textContent = 'Location found. Please enter your area or town and street or landmark.';
        }, function (error) {
          locationStatus.textContent = error.code === error.PERMISSION_DENIED
            ? 'Location access was denied. Please enter your delivery details manually.'
            : 'We could not get your location. Please enter your delivery details manually.';
        }, { timeout: 10000 });
      } catch (error) {
        locationStatus.textContent = 'We could not get your location. Please enter your delivery details manually.';
      }
    });

    form.addEventListener('submit', function (event) {
      event.preventDefault();
      save();
    });

    document.addEventListener('keydown', function (event) {
      if (overlay.hidden) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close();
      } else if (event.key === 'Tab') {
        focusFirstOrLast(event);
      }
    });

    return {
      open: open,
      getDetails: function () { return savedDetails ? Object.assign({}, savedDetails) : null; },
      formatSummary: formatSummary
    };
  }

  global.MistikalDelivery = Object.freeze({ init: init });
})(window);
