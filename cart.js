(function (global) {
  'use strict';

  const storageKeys = {
    retail: 'mistikal_retail_cart',
    wholesale: 'mistikal_wholesale_cart'
  };

  function createCart(config) {
    if (!config || !Object.prototype.hasOwnProperty.call(storageKeys, config.storeName)) {
      throw new Error('MistikalCart requires a valid storeName.');
    }
    if (config.storageKey !== storageKeys[config.storeName]) {
      throw new Error('MistikalCart received an invalid storageKey for ' + config.storeName + '.');
    }
    if (config.currency !== 'GHS') {
      throw new Error('MistikalCart currently supports GHS only.');
    }
    if (typeof config.minimumQuantity !== 'number' && typeof config.minimumQuantity !== 'function') {
      throw new Error('MistikalCart requires a minimumQuantity rule.');
    }

    const items = [];
    const overlay = document.createElement('div');
    overlay.className = 'mistikal-cart-overlay';
    overlay.hidden = true;

    const panel = document.createElement('section');
    panel.className = 'mistikal-cart-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'mistikalCartTitle');

    const closeButton = document.createElement('button');
    closeButton.className = 'mistikal-cart-close';
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Close cart');
    closeButton.innerHTML = '<i class="fas fa-xmark" aria-hidden="true"></i>';

    const title = document.createElement('h2');
    title.id = 'mistikalCartTitle';
    title.textContent = config.storeName === 'retail' ? 'Your Retail Cart' : 'Your Wholesale Cart';

    const emptyMessage = document.createElement('p');
    emptyMessage.className = 'mistikal-cart-empty';
    emptyMessage.textContent = 'Your cart is empty. Add products to get started.';

    const list = document.createElement('ul');
    list.className = 'mistikal-cart-items';
    list.setAttribute('aria-label', 'Cart items');
    list.hidden = true;

    const status = document.createElement('p');
    status.className = 'mistikal-cart-status';
    status.setAttribute('role', 'status');
    status.setAttribute('aria-live', 'polite');

    const total = document.createElement('p');
    total.className = 'mistikal-cart-total';
    total.textContent = 'Cart total: GHS 0.00';

    const clearButton = document.createElement('button');
    clearButton.className = 'mistikal-cart-clear';
    clearButton.type = 'button';
    clearButton.textContent = 'Clear cart';
    clearButton.disabled = true;

    const extra = document.createElement('div');
    extra.className = 'mistikal-cart-extra';

    if (config.extraContent && config.extraContent.content) {
      extra.appendChild(config.extraContent.content.cloneNode(true));
    }

    panel.append(closeButton, title, emptyMessage, list, status, total, clearButton, extra);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    const openButtons = Array.from(document.querySelectorAll('[data-mistikal-cart-open]'));
    let lastTrigger = openButtons[0] || null;

    function minimumFor(item) {
      const rule = config.minimumQuantity;
      const value = typeof rule === 'function' ? rule(item) : rule;
      const minimum = Number(value);
      return Number.isSafeInteger(minimum) && minimum >= 1 ? Math.min(minimum, 999) : 1;
    }

    function boundedQuantity(item, quantity) {
      const number = Number(quantity);
      const wholeNumber = Number.isFinite(number) ? Math.trunc(number) : minimumFor(item);
      return Math.max(minimumFor(item), Math.min(999, wholeNumber));
    }

    function formatMoney(amount) {
      return config.currency + ' ' + Number(amount).toFixed(2);
    }

    function render() {
      emptyMessage.hidden = items.length > 0;
      list.hidden = items.length === 0;
      clearButton.disabled = items.length === 0;
      list.replaceChildren();

      items.forEach(function (item) {
        const row = document.createElement('li');
        row.className = 'mistikal-cart-item';
        const name = document.createElement('span');
        name.className = 'mistikal-cart-item-name';
        name.textContent = item.name;
        const quantity = document.createElement('span');
        quantity.className = 'mistikal-cart-item-quantity';
        quantity.textContent = 'Quantity: ' + item.quantity;
        row.append(name, quantity);
        list.appendChild(row);
      });

      const knownTotal = items.reduce(function (sum, item) {
        return item.unitPrice === null ? sum : sum + item.unitPrice * item.quantity;
      }, 0);
      total.textContent = 'Cart total: ' + formatMoney(knownTotal);
    }

    function addItem(product, quantity) {
      if (!product || !product.id || !product.name) {
        status.textContent = 'This product could not be added to the cart.';
        return false;
      }

      const unitPrice = product.unitPrice === null || product.unitPrice === undefined
        ? null
        : Number(product.unitPrice);
      if (unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0)) {
        status.textContent = 'This product has an invalid price and could not be added.';
        return false;
      }

      const productData = {
        id: String(product.id),
        name: String(product.name),
        unitPrice: unitPrice,
        moq: Number.isSafeInteger(Number(product.moq)) && Number(product.moq) > 0
          ? Number(product.moq)
          : null
      };
      const amount = quantity === undefined ? minimumFor(productData) : boundedQuantity(productData, quantity);
      const existing = items.find(function (item) { return item.id === productData.id; });

      if (existing) {
        existing.quantity = boundedQuantity(existing, existing.quantity + amount);
      } else {
        productData.quantity = boundedQuantity(productData, amount);
        items.push(productData);
      }

      status.textContent = 'Added to cart.';
      render();
      return true;
    }

    function getItems() {
      return items.map(function (item) { return Object.assign({}, item); });
    }

    function getCount() {
      return items.reduce(function (count, item) { return count + item.quantity; }, 0);
    }

    function getTotal() {
      return items.reduce(function (sum, item) {
        return item.unitPrice === null ? sum : sum + item.unitPrice * item.quantity;
      }, 0);
    }

    function open(trigger) {
      if (trigger) lastTrigger = trigger;
      overlay.hidden = false;
      document.body.classList.add('mistikal-cart-open');
      closeButton.focus();
    }

    function close(restoreFocus) {
      overlay.hidden = true;
      document.body.classList.remove('mistikal-cart-open');
      if (restoreFocus !== false && lastTrigger) lastTrigger.focus();
    }

    openButtons.forEach(function (button) {
      button.addEventListener('click', function () { open(button); });
    });

    closeButton.addEventListener('click', function () { close(true); });
    overlay.addEventListener('click', function (event) {
      if (event.target === overlay) close(true);
    });

    document.addEventListener('click', function (event) {
      const button = event.target.closest('[data-cart-add]');
      if (!button) return;

      const productElement = button.dataset.id
        ? button
        : button.closest('[data-wholesale-product]');
      if (!productElement) {
        status.textContent = 'This product could not be added to the cart.';
        return;
      }

      const product = {
        id: productElement.dataset.id,
        name: productElement.dataset.name || productElement.dataset.product,
        unitPrice: productElement.dataset.price,
        moq: productElement.dataset.moq
      };
      const initialQuantity = config.storeName === 'wholesale' ? product.moq : 1;
      if (addItem(product, initialQuantity)) {
        const originalText = button.dataset.originalText || button.textContent;
        button.dataset.originalText = originalText;
        button.textContent = 'Added to Cart';
        global.setTimeout(function () { button.textContent = originalText; }, 1000);
      }
    });

    render();

    return {
      addItem: addItem,
      getItems: getItems,
      getCount: getCount,
      getTotal: getTotal,
      open: open,
      close: close,
      formatMoney: formatMoney,
      config: Object.freeze({
        storeName: config.storeName,
        storageKey: config.storageKey,
        currency: config.currency,
        minimumQuantity: config.minimumQuantity
      })
    };
  }

  global.MistikalCart = Object.freeze({
    init: createCart
  });
})(window);
