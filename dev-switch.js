(function () { // DEV-SWITCH: remove before launch
  const sides = [ // DEV-SWITCH: remove before launch
    { id: 'customer', label: 'Customer', home: 'home.html' }, // DEV-SWITCH: remove before launch
    { id: 'business', label: 'Business', home: 'business/index.html' } // DEV-SWITCH: remove before launch
  ]; // DEV-SWITCH: remove before launch
  const enabledKey = 'mistikal_dev'; // DEV-SWITCH: remove before launch
  const lastPageKey = (sideId) => 'mistikal_dev_last_' + sideId; // DEV-SWITCH: remove before launch
  const pageUrl = new URL(window.location.href); // DEV-SWITCH: remove before launch
  const requestedMode = pageUrl.searchParams.get('dev'); // DEV-SWITCH: remove before launch
  const businessSide = sides.find((side) => side.id === 'business'); // DEV-SWITCH: remove before launch
  const defaultSide = sides.find((side) => side.id === 'customer') || sides[0]; // DEV-SWITCH: remove before launch
  if (requestedMode === '1') { // DEV-SWITCH: remove before launch
    try { window.localStorage.setItem(enabledKey, '1'); } catch (error) {} // DEV-SWITCH: remove before launch
  } else if (requestedMode === '0') { // DEV-SWITCH: remove before launch
    try { window.localStorage.removeItem(enabledKey); } catch (error) {} // DEV-SWITCH: remove before launch
  } // DEV-SWITCH: remove before launch
  let enabled = false; // DEV-SWITCH: remove before launch
  try { enabled = window.localStorage.getItem(enabledKey) === '1'; } catch (error) {} // DEV-SWITCH: remove before launch
  if (!enabled || sides.length < 2) return; // DEV-SWITCH: remove before launch
  const currentUrl = new URL(window.location.href); // DEV-SWITCH: remove before launch
  currentUrl.searchParams.delete('dev'); // DEV-SWITCH: remove before launch
  const addressPath = currentUrl.pathname.toLowerCase(); // DEV-SWITCH: remove before launch
  const pathSegments = addressPath.split('/').filter(Boolean); // DEV-SWITCH: remove before launch
  const isBusinessPage = pathSegments.includes('business'); // DEV-SWITCH: remove before launch
  const folderSide = sides.find((side) => pathSegments.includes(side.id)); // DEV-SWITCH: remove before launch
  const currentSide = (isBusinessPage && businessSide) || folderSide || defaultSide; // DEV-SWITCH: remove before launch
  const siteBase = new URL('.', currentUrl.href); // DEV-SWITCH: remove before launch
  const sideFolder = pathSegments.findIndex((segment) => sides.some((side) => side.id === segment)); // DEV-SWITCH: remove before launch
  if (sideFolder >= 0) siteBase.pathname = '/' + pathSegments.slice(0, sideFolder).join('/') + '/'; // DEV-SWITCH: remove before launch
  const currentPath = currentUrl.pathname + currentUrl.search + currentUrl.hash; // DEV-SWITCH: remove before launch
  try { window.localStorage.setItem(lastPageKey(currentSide.id), currentPath); } catch (error) {} // DEV-SWITCH: remove before launch
  const button = document.createElement('button'); // DEV-SWITCH: remove before launch
  button.type = 'button'; // DEV-SWITCH: remove before launch
  button.id = 'mistikal-dev-switch'; // DEV-SWITCH: remove before launch
  button.className = 'dev-switch-button'; // DEV-SWITCH: remove before launch
  button.setAttribute('data-dev-switch', ''); // DEV-SWITCH: remove before launch
  button.setAttribute('aria-haspopup', sides.length > 2 ? 'menu' : 'false'); // DEV-SWITCH: remove before launch
  button.setAttribute('aria-expanded', 'false'); // DEV-SWITCH: remove before launch
  const label = document.createElement('span'); // DEV-SWITCH: remove before launch
  label.className = 'dev-switch-label'; // DEV-SWITCH: remove before launch
  button.appendChild(label); // DEV-SWITCH: remove before launch
  const menu = document.createElement('div'); // DEV-SWITCH: remove before launch
  menu.className = 'dev-switch-menu'; // DEV-SWITCH: remove before launch
  menu.setAttribute('data-dev-switch', ''); // DEV-SWITCH: remove before launch
  menu.setAttribute('role', 'menu'); // DEV-SWITCH: remove before launch
  menu.setAttribute('aria-label', 'Switch site side'); // DEV-SWITCH: remove before launch
  menu.hidden = true; // DEV-SWITCH: remove before launch
  function closeMenu(returnFocus) { // DEV-SWITCH: remove before launch
    menu.hidden = true; // DEV-SWITCH: remove before launch
    button.setAttribute('aria-expanded', 'false'); // DEV-SWITCH: remove before launch
    if (returnFocus) button.focus(); // DEV-SWITCH: remove before launch
  } // DEV-SWITCH: remove before launch
  function switchTo(side) { // DEV-SWITCH: remove before launch
    let destination = side.home; // DEV-SWITCH: remove before launch
    try { // DEV-SWITCH: remove before launch
      const savedPage = window.localStorage.getItem(lastPageKey(side.id)); // DEV-SWITCH: remove before launch
      if (savedPage) { // DEV-SWITCH: remove before launch
        const savedUrl = new URL(savedPage, siteBase.href); // DEV-SWITCH: remove before launch
        if (savedUrl.origin === window.location.origin && ['http:', 'https:', 'file:'].includes(savedUrl.protocol) && (side.id !== 'business' || savedUrl.pathname.toLowerCase().includes('/business/'))) destination = savedUrl.href; // DEV-SWITCH: remove before launch
      } // DEV-SWITCH: remove before launch
    } catch (error) {} // DEV-SWITCH: remove before launch
    const targetUrl = new URL(destination, siteBase.href); // DEV-SWITCH: remove before launch
    targetUrl.searchParams.delete('dev'); // DEV-SWITCH: remove before launch
    window.location.href = targetUrl.href; // DEV-SWITCH: remove before launch
  } // DEV-SWITCH: remove before launch
  function renderLabel() { // DEV-SWITCH: remove before launch
    const otherSides = sides.filter((side) => side.id !== currentSide.id); // DEV-SWITCH: remove before launch
    label.textContent = currentSide.label + ' ⇄ ' + (otherSides.length === 1 ? otherSides[0].label : 'Choose side'); // DEV-SWITCH: remove before launch
    button.setAttribute('aria-label', 'Current side: ' + currentSide.label + '. Switch side.'); // DEV-SWITCH: remove before launch
  } // DEV-SWITCH: remove before launch
  renderLabel(); // DEV-SWITCH: remove before launch
  if (sides.length > 2) { // DEV-SWITCH: remove before launch
    sides.filter((side) => side.id !== currentSide.id).forEach((side) => { // DEV-SWITCH: remove before launch
      const option = document.createElement('button'); // DEV-SWITCH: remove before launch
      option.type = 'button'; // DEV-SWITCH: remove before launch
      option.className = 'dev-switch-option'; // DEV-SWITCH: remove before launch
      option.setAttribute('data-dev-switch', ''); // DEV-SWITCH: remove before launch
      option.setAttribute('role', 'menuitem'); // DEV-SWITCH: remove before launch
      option.textContent = 'Switch to ' + side.label; // DEV-SWITCH: remove before launch
      option.addEventListener('click', () => switchTo(side)); // DEV-SWITCH: remove before launch
      menu.appendChild(option); // DEV-SWITCH: remove before launch
    }); // DEV-SWITCH: remove before launch
    button.addEventListener('click', () => { // DEV-SWITCH: remove before launch
      const isOpen = menu.hidden; // DEV-SWITCH: remove before launch
      menu.hidden = !isOpen; // DEV-SWITCH: remove before launch
      button.setAttribute('aria-expanded', String(isOpen)); // DEV-SWITCH: remove before launch
      if (isOpen) menu.querySelector('button').focus(); // DEV-SWITCH: remove before launch
    }); // DEV-SWITCH: remove before launch
    menu.addEventListener('keydown', (event) => { // DEV-SWITCH: remove before launch
      if (event.key === 'Escape') { event.preventDefault(); closeMenu(true); } // DEV-SWITCH: remove before launch
    }); // DEV-SWITCH: remove before launch
    document.addEventListener('click', (event) => { // DEV-SWITCH: remove before launch
      if (!button.contains(event.target) && !menu.contains(event.target)) closeMenu(false); // DEV-SWITCH: remove before launch
    }); // DEV-SWITCH: remove before launch
    document.body.appendChild(menu); // DEV-SWITCH: remove before launch
  } else { // DEV-SWITCH: remove before launch
    button.addEventListener('click', () => switchTo(sides.find((side) => side.id !== currentSide.id))); // DEV-SWITCH: remove before launch
  } // DEV-SWITCH: remove before launch
  document.body.appendChild(button); // DEV-SWITCH: remove before launch
})(); // DEV-SWITCH: remove before launch
