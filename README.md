# CallAndReturn

`callandreturn.html` is now structured as a publishable single-page corpus app.

## Corpus layout

- Seeded corpus files live under `data/corpus/<type>/`.
- The browser loads bundled documents through `data/corpus/manifest.json`.
- Existing source docs were organized into `journal`, `note`, `system`, and `doc` folders.
- Empty `essay` and `message` folders are scaffolded so future categories can be added without reshaping the app.

## Local ingestion

- The UI supports manual text entry.
- The import button uses `showOpenFilePicker()` when the host supports it, then falls back to a normal hidden file input.
- Imported files are stored locally in browser storage. They do not overwrite the seeded corpus on disk.
- In-browser import currently supports `.txt`, `.md`, `.html`, and `.json`.

## Publishing note

- For public deployment, set `window.callAndReturnConfig.chatEndpoint` before loading the page and proxy model calls through your own backend.
- A direct Anthropic key path is still supported for private local testing only.
