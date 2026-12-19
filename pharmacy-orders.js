(function (global) {
  'use strict';

  function neonConfigReady() {
    const cfg = global.MISTIKAL_NEON_CONFIG || {};
    return Boolean(
      typeof cfg.authUrl === 'string' && cfg.authUrl.trim() &&
      typeof cfg.dataApiUrl === 'string' && cfg.dataApiUrl.trim()
    );
  }

  async function getStorefront() {
    if (!neonConfigReady()) return null;
    try {
      const module = await import('./storefront-api.mjs?v=20261219b');
      return module.default || module;
    } catch (_) {
      return null;
    }
  }

  function normalizeChannel(channel) {
    const value = String(channel || '').trim().toLowerCase();
    if (value === 'retail_pharmacy' || value === 'retail-pharmacy') return 'retail';
    if (value === 'pharmacy' || value === 'retail' || value === 'wholesale') return value;
    return 'retail';
  }

  async function createOrder(payload, attachmentFile) {
    if (!neonConfigReady()) {
      return {
        configured: false,
        ok: false,
        status: 0,
        data: null,
        error: 'Online ordering is not active yet. Please call +233 594 381 777.'
      };
    }

    const storefront = await getStorefront();
    if (!storefront) {
      return {
        configured: true,
        ok: false,
        status: 0,
        data: null,
        error: 'The online store could not be loaded. Check your connection and try again.'
      };
    }

    const delivery = payload && payload.delivery && typeof payload.delivery === 'object'
      ? payload.delivery
      : {};
    const notes = [
      String(payload && payload.notes || '').trim(),
      attachmentFile && attachmentFile.name
        ? 'Customer selected an order list file: ' + attachmentFile.name + ' (file not uploaded).'
        : ''
    ].filter(Boolean).join('\n');

    const result = await storefront.createOrder({
      channel: normalizeChannel(payload && payload.channel),
      customerName: payload && (payload.customer_name || payload.customerName || delivery.fullName || ''),
      customerPhone: payload && (payload.customer_phone || payload.customerPhone || delivery.phone || ''),
      customerEmail: payload && (payload.customer_email || payload.customerEmail || ''),
      organizationName: payload && (payload.organization_name || payload.organizationName || ''),
      deliveryAddress: payload && (payload.delivery_address || payload.deliveryAddress || delivery.street || ''),
      deliveryCity: payload && (payload.delivery_city || payload.deliveryCity || delivery.areaTown || ''),
      notes: notes,
      items: Array.isArray(payload && payload.items) ? payload.items : []
    });

    if (result.error) {
      return {
        configured: true,
        ok: false,
        status: 400,
        data: null,
        error: result.error
      };
    }

    return {
      configured: true,
      ok: true,
      status: 200,
      data: result.data,
      error: null
    };
  }

  async function lookupOrder(reference, contact) {
    if (!neonConfigReady()) {
      return { configured: false, ok: false, data: null, error: 'Online order tracking is not active yet.' };
    }
    const storefront = await getStorefront();
    if (!storefront) {
      return { configured: true, ok: false, data: null, error: 'Order tracking could not be loaded. Please try again.' };
    }
    const result = await storefront.lookupOrder(reference, contact);
    if (result.error) {
      return { configured: true, ok: false, data: null, error: result.error };
    }
    if (!result.data) {
      return { configured: true, ok: false, data: null, error: 'No order matched that reference and phone/email.' };
    }
    return { configured: true, ok: true, data: result.data, error: null };
  }

  async function submitPrescription() {
    return {
      configured: true,
      ok: false,
      status: 0,
      data: null,
      error: 'Online prescription upload is not active yet. Please use the email request option or call +233 594 381 777.'
    };
  }

  global.MistikalOrdersApi = {
    isConfigured: function () {
      return neonConfigReady();
    },

    canSubmitPrescriptions: function () {
      return false;
    },

    createOrder: createOrder,
    submitPrescription: submitPrescription,
    lookupOrder: lookupOrder
  };
})(window);
