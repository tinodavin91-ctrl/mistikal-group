(function (global) {
  'use strict';

  const storageKeys = {
    retail: 'mistikal_retail_cart',
    wholesale: 'mistikal_wholesale_cart',
    mistikalRetail: 'mistikal_retail_store_cart'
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
    let undoRecord = null;
    let undoTimeout = null;
    const overlay = document.createElement('div');
    overlay.className = 'mistikal-cart-overlay';
    overlay.hidden = true;

    const panel = document.createElement('section');
    panel.className = 'mistikal-cart-panel';
    panel.setAttribute('role', 'dialog');
    panel.setAttribute('aria-modal', 'true');
    panel.setAttribute('aria-labelledby', 'mistikalCartTitle');
    panel.tabIndex = -1;

    const closeButton = document.createElement('button');
    closeButton.className = 'mistikal-cart-close';
    closeButton.type = 'button';
    closeButton.setAttribute('aria-label', 'Close cart');
    closeButton.innerHTML = '<i class="fas fa-xmark" aria-hidden="true"></i>';

    const title = document.createElement('h2');
    title.id = 'mistikalCartTitle';
    title.textContent = config.title || (config.storeName === 'retail' ? 'Your Retail Cart' : 'Your Wholesale Cart');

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

    const storageStatus = document.createElement('p');
    storageStatus.className = 'mistikal-cart-storage-status';
    storageStatus.setAttribute('role', 'status');
    storageStatus.setAttribute('aria-live', 'polite');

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
    const requestButtons = Array.from(extra.querySelectorAll('[data-cart-request]'));

    panel.append(closeButton, title, emptyMessage, list, status, storageStatus, total, clearButton, extra);
    overlay.appendChild(panel);
    document.body.appendChild(overlay);

    const openButtons = Array.from(document.querySelectorAll('[data-mistikal-cart-open]'));
    const countBadges = Array.from(document.querySelectorAll('[data-mistikal-cart-count]'));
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

      const count = getCount();
      countBadges.forEach(function (badge) {
        badge.textContent = String(count);
        badge.setAttribute('aria-label', String(count) + (count === 1 ? ' item' : ' items'));
      });
      openButtons.forEach(function (button) {
        button.setAttribute('aria-label', 'Open ' + (config.cartLabel || config.storeName) + ' cart, ' + count + (count === 1 ? ' item' : ' items'));
      });
      requestButtons.forEach(function (button) {
        button.disabled = items.length === 0;
      });

      items.forEach(function (item) {
        const row = document.createElement('li');
        row.className = 'mistikal-cart-item';
        row.dataset.itemId = item.id;

        const name = document.createElement('span');
        name.className = 'mistikal-cart-item-name';
        name.textContent = item.name;

        const unitPrice = document.createElement('span');
        unitPrice.className = 'mistikal-cart-unit-price';
        unitPrice.textContent = item.unitPrice === null ? 'Price on request' : formatMoney(item.unitPrice) + ' each';

        const controls = document.createElement('div');
        controls.className = 'mistikal-cart-quantity-controls';

        const decrease = document.createElement('button');
        decrease.type = 'button';
        decrease.className = 'mistikal-cart-quantity-button';
        decrease.textContent = '−';
        decrease.setAttribute('aria-label', 'Decrease quantity for ' + item.name);
        decrease.dataset.cartAction = 'decrease';
        decrease.dataset.itemId = item.id;
        decrease.disabled = item.quantity <= minimumFor(item);

        const quantity = document.createElement('input');
        quantity.className = 'mistikal-cart-quantity-input';
        quantity.type = 'number';
        quantity.inputMode = 'numeric';
        quantity.min = String(minimumFor(item));
        quantity.max = '999';
        quantity.step = '1';
        quantity.value = String(item.quantity);
        quantity.setAttribute('aria-label', 'Quantity for ' + item.name);
        quantity.dataset.itemId = item.id;

        const increase = document.createElement('button');
        increase.type = 'button';
        increase.className = 'mistikal-cart-quantity-button';
        increase.textContent = '+';
        increase.setAttribute('aria-label', 'Increase quantity for ' + item.name);
        increase.dataset.cartAction = 'increase';
        increase.dataset.itemId = item.id;
        increase.disabled = item.quantity >= 999;

        controls.append(decrease, quantity, increase);

        const lineTotal = document.createElement('span');
        lineTotal.className = 'mistikal-cart-line-total';
        lineTotal.textContent = item.unitPrice === null
          ? 'Line total: Price on request'
          : 'Line total: ' + formatMoney(item.unitPrice * item.quantity);

        const remove = document.createElement('button');
        remove.className = 'mistikal-cart-remove';
        remove.type = 'button';
        remove.setAttribute('aria-label', 'Remove ' + item.name + ' from cart');
        remove.dataset.cartAction = 'remove';
        remove.dataset.itemId = item.id;
        remove.innerHTML = '<i class="fas fa-trash" aria-hidden="true"></i>';

        row.append(name, unitPrice, controls, lineTotal, remove);
        list.appendChild(row);
      });

      const knownTotal = items.reduce(function (sum, item) {
        return item.unitPrice === null ? sum : sum + item.unitPrice * item.quantity;
      }, 0);
      total.textContent = items.some(function (item) { return item.unitPrice === null; })
        ? 'Cart total: Price on request'
        : 'Cart total: ' + formatMoney(knownTotal);
      global.dispatchEvent(new global.CustomEvent('mistikal-cart-change', {
        detail: { storeName: config.storeName, items: getItems(), total: getTotal() }
      }));
    }

    function focusQuantityInput(itemId) {
      const input = Array.from(list.querySelectorAll('.mistikal-cart-quantity-input'))
        .find(function (entry) { return entry.dataset.itemId === itemId; });
      if (input) input.focus();
    }

    function saveCart() {
      try {
        global.localStorage.setItem(config.storageKey, JSON.stringify({
          version: 1,
          items: items.map(function (item) {
            return {
              id: item.id,
              name: item.name,
              unitPrice: item.unitPrice,
              quantity: item.quantity,
              moq: item.moq
            };
          })
        }));
        storageStatus.textContent = '';
        return true;
      } catch (error) {
        storageStatus.textContent = 'Cart changes could not be saved in this browser.';
        return false;
      }
    }

    function readCart() {
      let serialized;
      try {
        serialized = global.localStorage.getItem(config.storageKey);
      } catch (error) {
        storageStatus.textContent = 'Cart storage is unavailable. Changes will stay in this tab.';
        return [];
      }

      if (!serialized) {
        storageStatus.textContent = '';
        return [];
      }

      let stored;
      try {
        stored = JSON.parse(serialized);
      } catch (error) {
        storageStatus.textContent = 'Saved cart data was damaged. Starting with an empty cart.';
        try {
          global.localStorage.removeItem(config.storageKey);
        } catch (removeError) {
          storageStatus.textContent = 'Saved cart data was damaged and could not be cleared.';
        }
        return [];
      }

      if (!stored || !Array.isArray(stored.items)) {
        storageStatus.textContent = 'Saved cart data was invalid. Starting with an empty cart.';
        try {
          global.localStorage.removeItem(config.storageKey);
        } catch (removeError) {
          storageStatus.textContent = 'Saved cart data was invalid and could not be cleared.';
        }
        return [];
      }

      let skippedItems = 0;
      const restored = [];
      stored.items.forEach(function (savedItem) {
        if (!savedItem || typeof savedItem.id !== 'string' || !savedItem.id ||
            typeof savedItem.name !== 'string' || !savedItem.name ||
            !Number.isSafeInteger(savedItem.quantity) || savedItem.quantity < 1) {
          skippedItems += 1;
          return;
        }

        const unitPrice = savedItem.unitPrice === null || savedItem.unitPrice === undefined
          ? null
          : Number(savedItem.unitPrice);
        const moq = Number.isSafeInteger(savedItem.moq) && savedItem.moq > 0 && savedItem.moq <= 999
          ? savedItem.moq
          : null;
        if ((unitPrice !== null && (!Number.isFinite(unitPrice) || unitPrice < 0)) ||
            (config.storeName === 'wholesale' && moq === null)) {
          skippedItems += 1;
          return;
        }

        const item = {
          id: savedItem.id,
          name: savedItem.name,
          unitPrice: unitPrice,
          moq: moq
        };
        item.quantity = boundedQuantity(item, savedItem.quantity);
        const existing = restored.find(function (entry) { return entry.id === item.id; });
        if (existing) existing.quantity = boundedQuantity(existing, existing.quantity + item.quantity);
        else restored.push(item);
      });

      if (skippedItems > 0) {
        storageStatus.textContent = 'Some saved cart items were invalid and were skipped.';
      } else {
        storageStatus.textContent = '';
      }
      return restored;
    }

    function clearUndoTimeout() {
      if (undoTimeout !== null) {
        global.clearTimeout(undoTimeout);
        undoTimeout = null;
      }
    }

    function restoreRemovedItem() {
      if (!undoRecord) return;
      const itemId = undoRecord.item.id;
      const currentItem = items.find(function (item) { return item.id === undoRecord.item.id; });
      if (currentItem) {
        currentItem.quantity = boundedQuantity(currentItem, currentItem.quantity + undoRecord.item.quantity);
      } else {
        items.splice(Math.min(undoRecord.index, items.length), 0, undoRecord.item);
      }
      undoRecord = null;
      clearUndoTimeout();
      status.textContent = 'Item restored to cart.';
      render();
      saveCart();
      focusQuantityInput(itemId);
    }

    function showUndo(item, index) {
      clearUndoTimeout();
      undoRecord = { item: item, index: index };
      status.replaceChildren(document.createTextNode('Item removed. '));
      const undoButton = document.createElement('button');
      undoButton.type = 'button';
      undoButton.className = 'mistikal-cart-undo';
      undoButton.textContent = 'Undo';
      undoButton.addEventListener('click', restoreRemovedItem);
      status.appendChild(undoButton);
      undoButton.focus();
      undoTimeout = global.setTimeout(function () {
        undoRecord = null;
        undoTimeout = null;
        status.textContent = '';
      }, 5000);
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
      saveCart();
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

    document.addEventListener('keydown', function (event) {
      if (overlay.hidden) return;
      if (document.querySelector('.retail-delivery-overlay:not([hidden]), .retail-order-overlay:not([hidden])')) return;
      if (event.key === 'Escape') {
        event.preventDefault();
        close(true);
        return;
      }
      if (event.key !== 'Tab') return;

      const focusable = Array.from(panel.querySelectorAll(
        'a[href], button:not(:disabled), input:not(:disabled), textarea:not(:disabled), select:not(:disabled), [tabindex]:not([tabindex="-1"])'
      )).filter(function (element) { return !element.closest('[hidden]'); });
      if (focusable.length === 0) {
        event.preventDefault();
        panel.focus();
        return;
      }

      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (event.shiftKey && (document.activeElement === first || !panel.contains(document.activeElement))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (document.activeElement === last || !panel.contains(document.activeElement))) {
        event.preventDefault();
        first.focus();
      }
    });

    list.addEventListener('click', function (event) {
      const button = event.target.closest('button[data-cart-action]');
      if (!button) return;

      const itemIndex = items.findIndex(function (item) { return item.id === button.dataset.itemId; });
      if (itemIndex < 0) return;
      const item = items[itemIndex];

      if (button.dataset.cartAction === 'increase') {
        item.quantity = boundedQuantity(item, item.quantity + 1);
        render();
        saveCart();
        const nextButton = Array.from(list.querySelectorAll('button[data-cart-action="increase"]'))
          .find(function (entry) { return entry.dataset.itemId === item.id; });
        if (nextButton) nextButton.focus();
      } else if (button.dataset.cartAction === 'decrease') {
        item.quantity = boundedQuantity(item, item.quantity - 1);
        render();
        saveCart();
        const nextButton = Array.from(list.querySelectorAll('button[data-cart-action="decrease"]'))
          .find(function (entry) { return entry.dataset.itemId === item.id; });
        if (nextButton) nextButton.focus();
      } else if (button.dataset.cartAction === 'remove') {
        items.splice(itemIndex, 1);
        render();
        showUndo(item, itemIndex);
        saveCart();
      }
    });

    list.addEventListener('change', function (event) {
      const input = event.target.closest('.mistikal-cart-quantity-input');
      if (!input) return;
      const item = items.find(function (entry) { return entry.id === input.dataset.itemId; });
      if (!item) return;
      const itemId = item.id;
      item.quantity = boundedQuantity(item, input.value);
      render();
      saveCart();
      focusQuantityInput(itemId);
    });

    clearButton.addEventListener('click', function () {
      items.length = 0;
      undoRecord = null;
      clearUndoTimeout();
      status.textContent = '';
      render();
      saveCart();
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

    global.addEventListener('storage', function (event) {
      if (event.key !== config.storageKey && event.key !== null) return;
      items.splice(0, items.length, ...readCart());
      undoRecord = null;
      clearUndoTimeout();
      status.textContent = 'Cart updated from another open tab.';
      render();
    });

    items.push(...readCart());
    render();

    function clear() {
      items.length = 0;
      undoRecord = null;
      clearUndoTimeout();
      status.textContent = '';
      render();
      saveCart();
    }

    return {
      addItem: addItem,
      clear: clear,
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
