# Temporary dev-switch removal checklist <!-- DEV-SWITCH: remove before launch -->
<!-- DEV-SWITCH: remove before launch -->
1. Delete the temporary script and stylesheet: `git rm dev-switch.js dev-switch.css`. <!-- DEV-SWITCH: remove before launch -->
2. Find every marked integration line with `rg -n "DEV-SWITCH|data-dev-switch" -g "*.html" -g "*.js" -g "*.css" .` and remove every result from the HTML pages. <!-- DEV-SWITCH: remove before launch -->
3. Find and delete the temporary footer link from `home.html` with `rg -n "data-temporary-link|Business workspace \(temporary\)" home.html`. <!-- DEV-SWITCH: remove before launch -->
4. Find and remove any remaining placeholder-menu links with `rg -n "Provider Portal" retail.html properties.html technologies.html enterprises.html`. <!-- DEV-SWITCH: remove before launch -->
5. Test the production pages at mobile and desktop widths; confirm no switch button, no development storage dependency, and no broken links remain. <!-- DEV-SWITCH: remove before launch -->
6. Remove the temporary builder shortcuts panel and styles, and the temporary Business home link; find them with `rg -n "provider-builder-shortcuts|provider-builder-soon|Business home" provider-portal.html provider-portal.css business/pharmacy/index.html business/pharmacy/pharmacy.css`. <!-- DEV-SWITCH: remove before launch -->
7. Delete this checklist: `git rm docs/dev-switch-removal.md`. <!-- DEV-SWITCH: remove before launch -->
