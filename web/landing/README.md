# Kumori landing pages

Follow the [web workspace setup](../README.md). Run the commands below from `web/`.

Preview the production build with `npm run build` followed by `npm run preview -w @kumori/landing`.

Screenshot and recording exports are generated locally and ignored by Git. Populate the galleries before opening them. Run `npm run screenshots` for the [general gallery](exports/index.html) or `npm run screenshots -- --gaming` for the [gaming gallery](exports/gaming/index.html). For GIF and MP4 exports, install the recorder with `npx playwright install ffmpeg`, then run:

```sh
KUMORI_FFMPEG_PATH=/path/to/ffmpeg npm run screenshots -- --gaming --motion
```
