# Teacher Workspace

A React + Vite assessment form. JSON Schema defines the assessment data contract and Ajv validates it in the browser.

## Run locally

From this directory:

```sh
npm install
npm run dev
```

Open the local URL printed by Vite. For a production build run `npm run build` and `npm run preview`.

## Code map

- `index.html` contains the React mount point.
- `src/main.jsx` mounts the application and imports styles.
- `src/App.jsx` owns form state, input rendering and the preview.
- `src/assessment.schema.json` defines required fields, string limits and the marks range.
- `src/validation.js` compiles the schema with Ajv and maps errors to fields.
- `src/styles.css` styles the page.
- `vite.config.js` configures the React plugin.

## Data flow

Input changes update React state. On submit, text is trimmed and marks are converted to a number. Ajv validates the resulting object. Valid data appears in the preview and invalid fields show messages.

This milestone has no backend, persistence or AI generation. When adding an API, reuse the schema for server-side validation as well.
