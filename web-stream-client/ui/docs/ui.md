# Viewer interface

`@kumori/ui` owns reusable components and their Cirrus appearance. The linked source package imports canonical tokens, local fonts, and Fold branding from `web/aesthetics`. Install `web/` as well as `web-stream-client/`; there is no published UI distribution. Vite deduplicates React, React DOM, Base UI, and Lucide across the workspaces.

The application owns the connect layout, recent devices, stream viewport, toolbar composition, and statistics drawn over media. Tailwind remains for application layout and media overlays; its semantic utility names refer to Cirrus tokens. There is no local shadcn component set or parallel theme.

The connect page uses the Kumori brand and Web Stream Client name, a labeled address field, recovery notices, recent devices, and an icon-only theme toggle. Each recent-device connection button contains its larger 16:9 thumbnail and description; forgetting stays a separate action. Device rows have an 8px gap. The saved theme is restored before paint. Light is the default, and theme switching also works when storage is blocked.

The viewer retains input modes, shortcuts, stream settings, audio, statistics/help, fullscreen, and disconnect. The video fills the remaining viewport without cropping. Popovers leave its dimensions unchanged. At widths up to 760px, connection information and disconnect occupy the first toolbar row, and the six stream controls occupy the second. Fullscreen requests the stage itself, preserving the existing browser exit and keyboard behavior.

The viewer opts into shared compact button, badge, menu, popover, select, and dialog variants. Its fine-pointer toolbar is 40px high on desktop and 72px across two rows; compact controls are 32px, with 44px minimum touch targets. Menu headings use heavier uppercase type to separate groups from choices.

Viewer popups use the shared start-aligned default, flipping to end when space requires it. They retain an 8px viewport inset and a visible border, so nested resolution and encoder choices remain distinct from the settings panel. Shared popup components expose placement and collision arguments for consumers that need an end-first or different-side preference.

Run `npm run test:browser` at the parent workspace for Chromium checks of the actual components. The test fixture is outside the production entry and supplies a real synthetic video track without contacting an agent. It supplements the headless protocol/input tests; it does not validate native host capture, audible audio, or a real remote session. Safari/WebKit streaming checks remain pending.
