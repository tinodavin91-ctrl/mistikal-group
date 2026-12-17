(function (global) {
  'use strict';

  function getConfig() {
    const cfg = global.MISTIKAL_SUPABASE_CONFIG || {};
    const url = typeof cfg.url === 'string' ? cfg.url.trim().replace(/\/+$/, '') : '';
    const anonKey = typeof cfg.anonKey === 'string' ? cfg.anonKey.trim() : '';
    return {
      configured: Boolean(url && anonKey),
      url: url,
      anonKey: anonKey
    };
  }

  async function callFunction(name, bodyOrFormData) {
    const cfg = getConfig();
    if (!cfg.configured) {
      return {
        configured: false,
        ok: false,
        error: 'Online backend is not configured yet. Set url and anonKey in diagnostics-config.js, or call +233 594 381 777.'
      };
    }

    const headers = {
      apikey: cfg.anonKey,
      Authorization: 'Bearer ' + cfg.anonKey
    };

    const isForm = typeof FormData !== 'undefined' && bodyOrFormData instanceof FormData;
    if (!isForm) {
      headers['Content-Type'] = 'application/json';
    }

    const response = await fetch(cfg.url + '/functions/v1/' + name, {
      method: 'POST',
      headers: headers,
      body: isForm ? bodyOrFormData : JSON.stringify(bodyOrFormData)
    });

    let data = {};
    try {
      data = await response.json();
    } catch (_) {
      data = {};
    }

    return {
      configured: true,
      ok: response.ok,
      status: response.status,
      data: data,
      error: response.ok ? null : (data.error || 'Request failed. Please try again.')
    };
  }

  global.MistikalOrdersApi = {
    isConfigured: function () {
      return getConfig().configured;
    },

    createOrder: function (payload, attachmentFile) {
      if (attachmentFile) {
        const form = new FormData();
        form.append('payload', JSON.stringify(payload));
        form.append('attachment', attachmentFile);
        return callFunction('create-order', form);
      }
      return callFunction('create-order', payload);
    },

    submitPrescription: function (details, file) {
      const form = new FormData();
      form.append('patient_name', details.patientName);
      form.append('patient_phone', details.phone);
      form.append('notes', details.notes || '');
      form.append('confirmed', String(Boolean(details.confirmed)));
      form.append('file', file);
      return callFunction('submit-prescription', form);
    },

    lookupOrder: function (reference) {
      return callFunction('lookup-order', { reference: reference });
    }
  };
})(window);
