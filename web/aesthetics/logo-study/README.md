# Cloud logo proposals

Five original one-color SVG cloud symbols, paired with the existing DynaPuff 500 Kumori wordmark. The user selected **C — Fold**, now adopted in the canonical design system and shared app branding. The other options are retained as exploration.

## Preview

From the repository root:

```sh
python3 -m http.server 4174 --bind 127.0.0.1 --directory web/aesthetics
```

Open [the comparison](http://127.0.0.1:4174/logo-study/). It shows light/dark lockups and 16/24/32px symbol samples. The page needs no JavaScript. Serve it over HTTP so external SVG references load consistently.

## Options

| Option                               | Construction                                   | Trade-off                                            |
| ------------------------------------ | ---------------------------------------------- | ---------------------------------------------------- |
| [A — Cloudlet](marks/a-cloudlet.svg) | Full, asymmetric cloud silhouette              | Softest match; closest to a familiar cloud           |
| [B — Breeze](marks/b-breeze.svg)     | One continuous outline with an inward curl     | Lighter presence; distinctive contour                |
| [C — Fold](marks/c-fold.svg)         | Solid cloud with one curved negative-space cut | Strong silhouette with a more individual signature   |
| [D — Tandem](marks/d-tandem.svg)     | Two offset clouds                              | Taller symbol; suggests a family of connected clouds |
| [E — Cloud K](marks/e-cloud-k.svg)   | Cloud with a transparent K counter             | Most explicit identity; initial reads best from 24px |

## Files and limits

`marks/` contains standalone 64×64-viewBox SVGs. Each uses `currentColor` and transparent negative space; inline them or use SVG references to inherit the brand ink. The wordmark remains HTML using the existing licensed local font, rather than being baked into each symbol file. `provenance.json` records authorship and option descriptions.

`exports/comparison.png` and `exports/mobile.png` are 2× browser captures with source metadata. The comparison is checked at 320, 390, 1024, and 1440px, including 200% text at 320px. Four axe scans report no violations; fonts, all SVG references, downloads, and console/asset responses pass. Independent finish review: **ship** for the proposal study, with no material findings. The K’s tight small-size counter is an intentionally visible selection trade-off.

The Impeccable CLI engine was unavailable; direct source inspection and browser captures provided the fallback. Verification uses headless Chrome. The selected production asset is [brand/fold.svg](../brand/fold.svg).
