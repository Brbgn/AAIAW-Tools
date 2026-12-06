# AAIAW design system

## Identity

Use Actual AI at Work or AAIAW. The brand mark is a simple stylized A in a rounded square. Use the [logo](../assets/branding/logo.svg) and [banner](../assets/branding/banner.svg) consistently. Avoid copying external brand identities.

## Shared appearance

All HTML pages use the same AAIAW masthead, logo, system font and top-right Light/Dark switch. The initial setting follows the device preference. Choosing a theme saves only that preference in the browser when storage is available; local copies still switch themes if a browser blocks persistence. This preference is independent of tool data.

The shared [palette and masthead](../development/theme/appearance.css) define accessible foregrounds, surfaces, links and status colors in both themes. Use tokens instead of choosing a separate palette for each page. Keep functional layouts distinct: file comparison, data grids and procedures do not need the same structure as the catalog.

A numbered heading prefix is heading text: use `.aa-step-number` to inherit the heading’s size, weight and line height. Keep badges that describe a section, such as “Optional”, beside the heading rather than inside it. Editable text fields and selects use the shared 1 rem entry size, even if their labels are smaller. Captions, metadata, table headings and compact status badges may use different sizes when their role calls for it.

Run `python3 development/scripts/appearance.py` and `python3 development/scripts/generate_catalog.py` after updating shared appearance. Then rebuild the Studio from its Core source. The build inlines the masthead and switch and updates exact CSP hashes so offline tools don't load external scripts, fonts or logos.

## Interaction

Provide one clear primary action, visible focus, labeled inputs, validation errors near their cause, confirmation for destructive actions and status announcements. On narrow screens stack controls; wide data tables may scroll inside their own region, not across the whole page. Preserve standalone functionality: use inline or embedded styling and icon assets where required.

Installation is a secondary action on the collection homepage, not on individual tools. Reuse the AAIAW mark and palette for regular and maskable icons. Offline readiness, errors and updates use text and accessible announcements, not color alone. Do not display a simulated install prompt.

## Public pages

Include a title, episode number, version, link to AAIAW tools, concise purpose, relevant privacy notice and fictional demo. Screenshots must depict actual current applications with fictional data, not generated mockups.
