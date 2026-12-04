# Gaming landing variant

Mode: Persuade. Adapt the approved landing page to people interested in self-hosted game streaming. Keep the original page at `/`; add this variant at `/gaming/`. Local-only work; deployment has not been requested.

## Direction contract

THESIS: Your games, running on your hardware, reached through a browser.

OWN-WORLD: Preserve Cirrus neutrals, Fjord actions, continuous borderless header, Fredoka headings, Manrope reading, and DynaPuff wordmark. Gameplay footage supplies the subject color; it is independent of the interface theme.

STORY: Explore an illustrative six-game cloud, understand host-to-browser streaming, consider comfortable places to play, and find the direct setup. Clearly distinguish the planned managed game platform.

FIRST VIEWPORT: A compact animated topology anchored by the proxy on the page’s center axis: six gameplay loops at left, a geometric SVG proxy in the middle, and three SVG consumer gaming PCs at right. Curved paths carry faster particles in both directions; activity lights pulse. On narrow screens the topology stacks. “Your games. Your cloud.”, supporting copy, and the action sit centered below the diagram. No visible diagram titles, game captions, flavor text, credits, or playback controls.

FORM: seed: none (pinned). The user replaced the first hero with “a matrix of GIFs … on the left … connected to our proxy server … to the right … computers” and bidirectional particles. Implement that explicit concept inside Cirrus; preserve both routes. No invented performance figures or live sessions.

FINISH: unreviewed and undocumented is unfinished; this build ends with the finish review, the verdict, DESIGN.md, and every shipping raster carrying its provenance.

## Evidence and boundaries

- Inherit `aesthetics/DESIGN.md`; preserve canonical design files and streaming UI.
- Gameplay uses public GIFs for Cyberpunk 2077, Elden Ring, Black Myth: Wukong, Helldivers 2, Forza Horizon 5, and Minecraft. Source pages and media URLs remain in `landing/public/gaming/network/provenance.json`; posters embed source metadata. Hardware is original geometric SVG in `GamingHardware.tsx`.
- Extend the existing setup composition with gaming copy; use the same shared React primitives and token CSS.

## Motion contract

The focal moment is the complete game cloud exchanging streams and input. Six silent local video loops and twelve small SVG particles form one bounded animation; particles take 1.2–1.75 seconds per journey, with slower activity lights. Motion follows the live reduced-motion preference, with static posters, lights, and paths and no gameplay requests when reduced. All loops stop offscreen or in hidden tabs and resume when visible. No animation library or visible playback control. The user explicitly requested OS preference detection instead of a pause button.

## Finish record

Fresh motion/visual review returned **ship** for the requested hero, with no material fixes. Nine browser tests, both static builds/type checking, formatting, and 32 accessibility scans pass. Eight high-resolution stills and updated GIF/MP4 exports are saved. Matching desktop/mobile normal/reduced sequences show advancing normal motion, pixel-identical reduced frames, and zero reduced video requests. Source/capture review covers sampled progression rather than measured frame pacing; physical devices and other browsers remain unchecked. Canonical Cirrus files and streaming UI remain unchanged.

2026-12-04: refreshed Cyberpunk, Forza, and Minecraft with HUD-free setting/action clips. Updated the three loops/posters, source records, and all exports. Build, type checking, two focused browser tests, formatting, and direct source/frame inspection pass; layout and motion behavior are unchanged.

Minecraft refinement: the user selected first-person mining GIF option 4, accepting the crosshair. Replaced only that loop/poster and updated source records/previews; the UI and motion behavior remain unchanged.

Centered layout: equal desktop side tracks and a dedicated 8–11rem proxy track align the hub with the heading/action. Gameplay matrix capped at 18.5rem; larger 6.25rem PCs use an outward stagger to balance the filled clips. Intermediate sizes shrink together; mobile retains the vertical composition. Geometry checks at eight widths and 200% text confirm the shared center axis and no overflow. Independent final layout review: **ship**, no material findings.
