# Temporary dev-switch removal checklist <!-- DEV-SWITCH: remove before launch -->
<!-- DEV-SWITCH: remove before launch -->
1. Delete the temporary script and stylesheet: `git rm dev-switch.js dev-switch.css`. <!-- DEV-SWITCH: remove before launch -->
2. Find every marked integration line with `rg -n "DEV-SWITCH|data-dev-switch" -g "*.html" -g "*.js" -g "*.css" .` and remove every result from the HTML pages. <!-- DEV-SWITCH: remove before launch -->
3. Find and delete the temporary footer link from `home.html` with `rg -n "data-temporary-link|Business workspace \(temporary\)" home.html`. <!-- DEV-SWITCH: remove before launch -->
4. Find and remove any remaining placeholder-menu links with `rg -n "Provider Portal" retail.html properties.html technologies.html enterprises.html`. <!-- DEV-SWITCH: remove before launch -->
5. Test the production pages at mobile and desktop widths; confirm no switch button, no development storage dependency, and no broken links remain. <!-- DEV-SWITCH: remove before launch -->
6. Remove this DEV-SWITCH checklist from the document, but preserve any unrelated guidance below. <!-- DEV-SWITCH: remove before launch -->

## Business back buttons (optional to remove)

To find the temporary Back button integrations, run:

```powershell
rg -n "data-business-back" business/index.html business/pharmacy/index.html business/diagnostics/index.html
```

Remove the marked stylesheet links, shared-script tags, Back button rows, links, and arrow icons from `business/index.html`, `business/pharmacy/index.html`, and `business/diagnostics/index.html`. The styling is in `business/back-button.css`; remove that file only if no other business page uses it.

Every business page must include the Back button.
