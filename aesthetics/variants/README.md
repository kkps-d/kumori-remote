# Five Kumori directions

Five alternatives to Cloudlight, with light and dark themes. Each is a complete visual direction with a resource workspace, streaming-client example, landing typography study, and interactive component foundations.

## Open the comparison

Open `index.html` directly, or run this from the repository root:

```sh
python3 -m http.server 4173 --directory aesthetics --bind 127.0.0.1
```

Then open [the comparison](http://127.0.0.1:4173/variants/index.html). No dependency installation or build is needed. The comparison works offline; fonts are local.

| Direction                    | Point of view         | Heading voice | Workspace                                                    |
| ---------------------------- | --------------------- | ------------- | ------------------------------------------------------------ |
| [Cirrus](cirrus/DESIGN.md)   | Space and presence    | Fredoka 500   | Open selected-resource plane beside the library              |
| [Stratus](stratus/DESIGN.md) | Precision and rhythm  | Nunito 780    | Filter rail, aligned resource table, selected-source action  |
| [Nimbus](nimbus/DESIGN.md)   | Layers and focus      | Baloo 2 650   | Tonal preview plane and floating session dock                |
| [Current](current/DESIGN.md) | Flow and connection   | Comfortaa 650 | Resource picker beside a source-to-browser route             |
| [Cumulus](cumulus/DESIGN.md) | Character and clarity | DynaPuff 500  | Centered library with an expressive heading and pill actions |

Manrope remains the shared body and control face. Primary actions use teal; yellow and raspberry retain warning/error meanings. The original [Cloudlight preview](../index.html) is preserved.

## Compare the same task

Use the five direction links to switch systems and the context tabs to inspect each surface. Search resources, filter by type, select an offline source, try a connection, mute audio, open settings, simulate an interruption and retry, or validate the sample form. All resource and stream content is illustrative.

Deep links use `?variant=current&theme=dark&context=stream`. Accepted variants are the five names above; contexts are `desk`, `stream`, `landing`, and `foundations`. Unknown variant and context values fall back to Cirrus and the front desk. An absent or invalid theme uses the saved choice, then light mode. Dark mode can be remembered locally; other example state is not stored. The URL takes precedence over a saved theme.

## Adopt a direction

Load `variants/tokens.css`, then `variants/components.css`. Set `data-variant` and `data-theme` on the document root before first paint:

```html
<html data-variant="current" data-theme="dark">
  <head>
    <link rel="stylesheet" href="/aesthetics/variants/tokens.css" />
    <link rel="stylesheet" href="/aesthetics/variants/components.css" />
  </head>
</html>
```

`tokens.css` imports the existing Cloudlight primitives and fonts, then each direction's semantic overrides. `components.css` imports the baseline component primitives and adds the `app-`, `resource-`, route, table, and dock patterns. Existing `k-` controls therefore inherit the selected system. Preserve the directory structure when copying files, including `aesthetics/fonts/` and `variants/fonts/`.

The individual `<direction>/tokens.css` files contain that direction's light and dark overrides. Load them after shared tokens when integrating just one direction. Custom font-face declarations live in `variants/tokens.css`; keep the declaration for the selected face if extracting a smaller package. The consuming application owns theme policy, state, resource data, permission checks, and streaming behavior.

Do not ship `boot.js`, `app.js`, or `comparison.css` as product behavior. These implement the reference selector and simulated interactions. `components.css` includes global base styles through the baseline import; review those when adopting an existing component library.

## Accessibility and motion

All controls retain visible 3px focus and at least 44px default height. Resource choices expose pressed state; status uses words and icons. Context tabs support arrows, Home, and End. Search preserves keyboard focus and caret while the results update. An offline source gives an explanation and disables connection. Errors explain recovery. A persistent live region announces important state changes.

The connecting route is the sole authored motion. It stops when the simulation finishes and becomes static for reduced motion. The preview never recolors media or inverts a page to produce dark mode.

## Fonts and limits

[Fredoka](https://github.com/google/fonts/tree/main/ofl/fredoka), [Baloo 2](https://github.com/google/fonts/tree/main/ofl/baloo2), [Comfortaa](https://github.com/google/fonts/tree/main/ofl/comfortaa), and [DynaPuff](https://github.com/google/fonts/tree/main/ofl/dynapuff) were downloaded from Google Fonts; their original SIL Open Font Licenses are in `fonts/`. Nunito and Manrope reuse the baseline assets. Additional writing systems need coverage and shaping tests.

The comparison requires JavaScript. These are static reference implementations, not production app integration or live WebRTC sessions. No final logo or character artwork is established. See [verification](docs/verification.md) for checked cases and remaining limits.
