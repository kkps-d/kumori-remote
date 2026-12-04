# Verification

Verified on 2026-12-03 against the production build in local headless Chrome.

- `npm run format:check`: passed.
- `npm test`: six integration tests passed, including TypeScript checking and the client/static prerender builds.
- 22 axe scans: no WCAG A/AA violations in the tested states. Coverage includes light/dark at 320, 390, 760, 1024, and 1440 CSS pixels, plus app/game previews and the alternate deployment panel at mobile and desktop sizes.
- No horizontal page overflow at the tested widths, in alternate panels, or with text enlarged to 200%.
- Keyboard tab switching, independent tab groups, FAQ expansion/collapse, saved theme restoration, and theme switching with blocked storage passed.
- Clipboard success and denial recovery passed. Reduced motion stops the connection animation.
- The static page retains product information, direct setup instructions, and working section links without JavaScript.
- Six production screenshots were opened and inspected after local fonts loaded: desktop/mobile in both themes and both desktop hero views. All are at 2× pixel density.
- Independent review: `ship`. All six captures were valid; its sole code-convention finding was resolved, checks rerun, and screenshots regenerated. Their hashes remained identical after the control-flow-only fix.

The Impeccable CLI engine was unavailable in this environment, so its context and detector commands could not run. Existing design files, direct source review, production captures, and independent visual review provide the fallback. Automated scans do not replace manual screen-reader testing; Firefox and Safari have not been checked in this task.

## Compact gaming hero (2026-12-03)

The `/gaming/` hero now uses the selected six games (Minecraft sixth), original geometric SVG hardware, and centered copy/action beneath a compact diagram. All requested visible labels, credits, flavor text, and playback controls are removed.

- `npm test`: nine browser tests pass, including type checking and both static route builds.
- 32 axe scans pass across five widths and both themes, plus the original route’s alternate states. No page overflow at 320–1440px or with text enlarged to 200%.
- Normal motion: all six gameplay loops decode/play; twelve paired particles take 1.2–1.75 seconds per journey. Live reduced-motion changes remove video sources/particles and stop indicator animation; restoring the preference resumes playback. Hidden-document and offscreen checks pause all three motion systems and confirm video times stay fixed. Returning onscreen resumes playback.
- Matching desktop/mobile capture sequences contain six frames each over approximately 2.2 seconds. Normal captures have six distinct frames; reduced captures are pixel-identical across the sequence. Reduced reports show zero video requests, zero particles, and static lights. No runtime errors were observed.
- Eight 2× stills cover full pages and first viewports, desktop/mobile, light/dark. Updated GIF and MP4 previews record normal browser playback. Review evidence lives in `.impeccable/review/compact-hero/` (generated, ignored).
- Source pages and GIF URLs remain in `public/gaming/network/provenance.json`; all six posters embed XMP provenance. The six VP9 loops total about 763 KiB. Generated proxy/PC rasters and the previous indie-game clips were removed.
- Fresh independent motion/visual review: **ship** for the requested hero, no material fixes. It reviewed all 24 evidence frames, four filmstrips, reports, source, and light/dark compositions. This supports sampled progression and layout, not measured frame pacing or physical-device smoothness.
- `npm run format:check`: passed. The updated capture script successfully regenerates desktop and mobile hero exports.

Browser coverage remains local headless Chrome. Physical devices, Firefox, Safari, and manual screen-reader testing were not checked. The Impeccable CLI engine remains unavailable; direct-source, browser, and independent capture review provide the fallback. General landing content and the streaming UI were not changed by this refinement. No commit was made.

## Gameplay clip refresh (2026-12-04)

Replaced only Cyberpunk 2077, Forza Horizon 5, and Minecraft footage/posters. The selected loops show a neon Night City drive, a modern Supra mountain-road drift, and a Minecraft forest pond with a fox. Sampled frames across each source loop have no HUD, debug overlays, or added captions. Source URLs remain in the manifest and poster XMP.

- Production build and TypeScript checking pass.
- Two focused browser tests pass: static gaming content and full playback/live reduced-motion/hidden/offscreen behavior.
- Formatting passes. All six posters retain XMP provenance; the six loops now total about 660 KiB.
- Regenerated eight 2× stills and the GIF/MP4 recording. Inspected selected clip samples, final desktop light and mobile dark renders. Layout and motion code are unchanged.

The prior full accessibility/layout review remains the 2026-12-03 baseline; it was not rerun for this asset-only update. Browser verification is headless Chrome. No commit.

### Selected Minecraft mining clip

The user chose option 4 from the Minecraft GIF shortlist, accepting its visible crosshair and lower source resolution. Replaced the Minecraft loop and poster with first-person diamond-pickaxe mining; the other five clips and UI code are unchanged. Manifest and poster XMP record the selected source. All loops now total about 629 KiB. Build/type checking, formatting, and the existing live playback/reduced-motion/visibility test pass. Gaming stills and the animated export were refreshed and inspected. No commit.

## Centered diagram layout (2026-12-04)

Rebalanced the desktop scene with equal outer tracks, a dedicated centered proxy track, a smaller gameplay matrix, and larger outward-staggered computers. The mobile topology and all footage remain the same.

- Build/type checking and formatting pass.
- Two relevant browser tests pass: responsive/reduced-motion accessibility and playback/visibility behavior. This includes ten axe scans across five widths and both themes, with no violations.
- Direct geometry checks at 320, 390, 640, 641, 760, 1024, 1440, and 1920px confirm the actual proxy shell and heading share the viewport’s center axis (within subpixel rounding). At 200% text the proxy stays centered. No horizontal overflow in these checks.
- Visual inspection covers desktop light/dark, mobile, and the 641px boundary. The diagram’s desktop visible outer bounds sit only 7–8px left of the axis because of SVG margins; independent review found that offset visually negligible.
- Final independent layout review: **ship**, with no material findings. It confirmed balance, grouping, connector clearance, and preserved mobile reading order.
- Refreshed all eight 2× stills and the GIF/MP4 preview. Generated geometry evidence is in `.impeccable/review/centered-layout/`.

The Impeccable CLI remains unavailable; isolated layout assessment, direct CSS/geometry inspection, and rendered review provide the fallback. Browser scope remains headless Chrome. No commit.

## Commit verification (2026-12-04)

Final `npm test` passes all nine browser tests, production/static builds, and TypeScript checking. All 32 accessibility scans pass. Formatting passes. The approved design work is ready for the requested commit; publishing remains outside scope.

## Web workspace relocation (2026-12-04)

Presentation modules and tooling now live under `web/`. Ran `npm --prefix web run format:check` and `npm --prefix web test` from the repository root: formatting, TypeScript checking, both prerendered builds, all nine browser tests, and all 32 accessibility scans pass. npm workspace links resolve to `web/landing` and `web/packages/ui`; moved package/lock/config files need no dependency reinstall. Local Markdown links and output/dependency ignore rules pass.

Compared all 102 originally tracked web files with their relocated counterparts. No source interface, CSS, HTML, or media bytes changed; only workspace documentation, capture instructions, and the source-path manifest changed. The production asset hashes match the prior build. Root Node manifests/config/dependencies are absent.

Restarted the development server from `web/` on port 5173. A live browser check confirms the gaming route, all three local font families, no horizontal overflow, no failed asset responses, and no runtime errors. The separate streaming-client workspace remains untouched.

## Fold branding (2026-12-04)

Adopted the selected canonical Fold SVG through the shared brand component and favicon pipeline, with unchanged wordmark typography. Build/type checking and all nine browser tests/32 accessibility scans pass. Header/footer light/dark/mobile captures and the animated preview are refreshed; the shared static reference contributes eight more passing accessibility scans. The emitted favicon is fetched successfully from the production build, and its path/transform matches both the selected proposal and canonical SVG. Fresh finish review: **ship** for the adoption, no material findings. Browser coverage remains Chrome.
