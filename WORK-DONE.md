# Completed work

## 2026-12-05

- Refined A's protocol prose with a shorter connection narrative, consistent client and lifecycle terminology, and a session-field table. Moved reporting before disconnection handling while preserving the protocol contract.

## 2026-12-04

- Trimmed configuration C's summary to its differences from B, moved the detailed diagram into C's design, consolidated LAN requirements, and replaced repeated WORK.md decisions with documentation links. Left the root README unchanged.
- Required local LAN connectivity for configuration C's node management and telemetry. Moved telemetry-server into the on-premises diagram and routed VPS viewer/session telemetry through the existing plexus WSS connection; removed the VPN/tunnel alternative for cluster connections.
- Adopted the selected Fold cloud symbol across the shared React brand, static reference, documented component snippet, and browser favicon, preserving the DynaPuff wordmark. Added canonical vector assets and provenance; retained the proposal study as the selection record. Refreshed landing/reference/theme captures, comparisons, archive, and animated preview. Build/type checking, formatting, nine browser tests, and 40 accessibility scans pass; selected/canonical/favicon paths and transforms match exactly. Fresh finish review returned ship with no material findings. Prepared the approved branding for the requested design commit.

- Recorded configuration C's proposed Swarm networking design, with one manager alongside node-plexus and ordinary game containers under Kumori's control. Updated the overview and diagram; prototype validation remains deferred.
- Created five simple cloud SVG logo proposals (Cloudlet, Breeze, Fold, Tandem, Cloud K) beside the unchanged DynaPuff wordmark. Added a live HTML light/dark comparison with 16/24/32px samples, downloadable SVGs, source records, and high-resolution captures. Four viewport/accessibility checks and enlarged-text reflow pass, with loaded fonts/SVGs and working downloads. Fresh independent review returned ship for the proposal study. Current application branding and canonical design tokens remain unchanged; selection is pending and no commit was made.

- Added configuration C's full managed-stack summary, vertical deployment diagram, and index entry, including node-plexus, shared storage, VXLAN networking, TURN-relayed streaming, telemetry, and private-connectivity requirements.
- Moved aesthetics, landing, the shared UI package, installed Node dependencies, package manifests/lockfile, TypeScript config, and web ignore rules into `web/`. Updated workspace setup docs, root links, and screenshot commands; added web module/structure guides. All 102 original tracked web files are present at their new paths, with interface/media bytes unchanged. Build/type checking, formatting, nine browser tests, 32 accessibility scans, npm workspace links, local documentation links, and ignore rules pass. Restored the live preview on port 5173 and verified fonts/assets without runtime errors. Root has no Node manifests, config, or node_modules.

- Removed configuration B's direct WebRTC path and updated its summary to require TURN-relayed streaming.
- Added configuration B's single-node game streaming summary, index entry, and vertical deployment diagram, with telemetry explicitly optional.

- Finalized the shared React/Base UI library and both prerendered landing pages for the requested design commit, including the centered gaming topology, selected footage, light/dark themes, source records, high-resolution previews, and module documentation. Final full build/type checking, formatting, nine browser tests, and 32 accessibility scans pass. Unrelated configuration-document changes remain separate.

- Centered the gaming hero’s proxy on the page axis using equal side tracks, reduced gameplay tile sizes, and larger outward-staggered PCs. Preserved selected footage and mobile composition. Build/type checking, formatting, two relevant browser tests, and ten accessibility scans pass. Measured center alignment at eight widths plus enlarged text with no overflow; independent final layout review returned ship with no material findings. Refreshed high-resolution stills and motion exports; no commit.

- Applied Minecraft GIF option 4: first-person mining with a diamond pickaxe and visible crosshair. Replaced the loop and reduced-motion poster, recorded its source in the manifest and embedded metadata, and refreshed gaming previews. Production/type builds and the existing playback/reduced-motion/visibility browser test pass. No commit.

- Replaced the Cyberpunk, Forza, and Minecraft hero clips with HUD-free Night City driving, modern Supra drifting, and a Minecraft forest/fox pond scene. Updated local optimized loops, static posters with embedded source metadata, the provenance manifest, and all gaming previews. Production/type builds, two focused browser tests (static content and live motion/visibility behavior), formatting, and direct clip/frame inspection pass. Changes remain uncommitted.

## 2026-12-03

- Refined the gaming hero with gameplay GIFs for Cyberpunk 2077, Elden Ring, Black Myth: Wukong, Helldivers 2, Forza Horizon 5, and Minecraft, delivered as optimized local loops. Replaced generated hardware images with original geometric SVG, compacted the topology, and centered the headline/action beneath it. Removed visible diagram/game labels, credits, flavor text, and pause control. Motion follows live reduced-motion preferences and hidden/offscreen visibility; particles are faster. Nine browser tests, type checking/builds, formatting, and 32 accessibility scans pass. Saved eight 2× stills, updated GIF/MP4 recordings, and matched motion evidence. Fresh independent review returned ship with no material fixes. No commit.

- Replaced the gaming hero with the user's animated game-cloud concept: six gameplay loops on the left, a generated proxy appliance in the center, and three home gaming PCs on the right, with activity lights and bidirectional particles. Added synchronized pause/resume, offscreen stopping, reduced-motion posters without video requests, responsive path measurement, creator credits, and embedded asset provenance. Removed superseded cover assets. Nine browser tests, type checking/static builds, and 32 accessibility scans pass; exported six 2× screenshots plus actual browser GIF/MP4 recordings. Independent review returned ship with no material findings. General landing and streaming UI remain unchanged; no commit.

- Added a gaming-only landing variant at `/gaming/`, preserving the original page and streaming UI. Reused shared Cirrus/Base UI components and the existing setup flow, added a selectable example game library with artwork from the predecessor project, and authored gaming copy and FAQ. Both routes have prerendered HTML and metadata. Eight browser tests and 32 accessibility scans pass; verified responsive/enlarged text, keyboard selection, asset loading, and original-page navigation. Exported six 2× screenshots and completed independent visual review with a ship verdict. Left changes uncommitted.

- Built the React landing page in `landing` and the shared Base UI component package `@kumori/ui` in `packages/ui`, leaving the streaming UI unchanged. Added sample product content, resource/deployment tabs, setup guidance, FAQ disclosures, persistent light/dark themes, static prerendering, module docs, and six high-resolution screenshots with a local gallery. Verified formatting, type checking/builds, six browser tests, 22 accessibility scans, responsive/200% text, keyboard behavior, clipboard recovery, and storage fallback. Independent visual review found one nested conditional; replaced it with straightforward control flow and reran checks.

- Established the approved combined Cirrus design as the sole shared design system after comparing five color strategies. Preserved neutral gray light/dark grounds, a continuous borderless top bar, bold blue resource selection, Fredoka headings, Manrope operation, and the DynaPuff wordmark; restored Fjord blue primary buttons and discarded all color alternatives. Refreshed canonical guides and component metadata, saved all eight tab screenshots with high-resolution comparisons and an archive, and verified browser interactions, responsive/enlarged text, accessibility, contrast, and independent visual review.

- Selected Cirrus as the sole shared design system, using Cumulus’s DynaPuff only for the Kumori wordmark while retaining Fredoka headings, Manrope controls, and light/dark themes. Removed alternate systems, comparison infrastructure/exports, and unused fonts; refreshed canonical guidance and the component sidecar. Verified responsive layouts, enlarged text, accessibility, interaction states, local fonts, and direct-file theme fallback. Cloudlight and the alternatives remain recoverable in earlier design commits.

- Added five reviewed design-system alternatives in `aesthetics/variants`: Cirrus, Stratus, Nimbus, Current, and Cumulus. Each has light/dark tokens, a distinct resource workspace, shared streaming/landing/foundation examples, local fonts, design guidance, and a working comparison. Preserved Cloudlight, cancelled the delayed run when the user asked to start, and verified 80 layout cases, 80 automated accessibility scans, all five interaction suites, and enlarged-text review fixes.

- Verified the migrated viewer against an isolated real session API, runner, OpenArena agent, and coturn relay in Chrome and Firefox. Confirmed authentication/ownership enforcement, relay-to-relay media, fresh-credential retry, invalid/expired TURN rejection, settings/input, logout/game-stop teardown, responsive layout, and emulated touch fallback. Firefox required OpenH264 in its temporary profile. Recorded results and removed temporary accounts, database, browser profile, containers, save volume, and network; no application or predecessor source changes were needed.

- Migrated the full streaming viewer into the `web-stream-client` npm workspace with a React-free headless ESM/declarations package and a full React UI consumer. Preserved direct and legacy game launches, protocols, and styling; excluded the compact viewer. Added lifecycle, binding cleanup, cancellation, and adapter tests. Verified format/lint/tests, both production base paths, standalone import safety, and real OpenArena streaming/controls/responsive behavior; documented existing advisories. Left predecessor repositories unchanged and removed temporary runtime test resources.

- Added a graphite dark variant to Cloudlight with shared semantic component tokens, a persistent accessible preview toggle, direct theme URLs, and a companion palette reference. Verified light/dark layouts, interactions, text zoom, theme persistence, storage fallbacks, palette agreement, and contrast; axe reported zero violations in both themes.

- Created the shared Cloudlight design system in `aesthetics` for the streaming client, front desk, and future landing page. Added light gray foundations, semantic teal/yellow/raspberry accents, self-hosted Nunito/Manrope fonts, reusable CSS components, an interactive responsive preview, and usage guidance. Verified five viewport widths, enlarged text, interaction states, keyboard focus, reduced motion, and automated accessibility; completed visual review fixes.

- Changed the planned remote desktop configuration diagram to flow from top to bottom.
- Replaced configuration B with an unlettered planned lightweight remote desktop summary and index entry. Grouped the connection diagram into on-premises and VPS deployments.

## 2026-12-02

- Added configuration B's summary, connection diagram, and index entry for authenticated remote streaming with front-desk and TURN.
- Moved the configuration overview to `docs/configurations/SUMMARY.md`, updated the README link, and documented the layout for future deployment guides.
- Added the configuration index with a link and summary for direct streaming, preserving the drafting instruction.
- Documented managed node routing through node-plexus and clarified that direct HTTP signaling comes from web-stream-client. Streaming agents retain their separate signaling connection to front-desk.
- Removed a conversational sentence accidentally included before the turn-relay summary.
