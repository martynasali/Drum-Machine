# Drum Machine development

Run commands from this directory after following the [setup instructions](../README.md). Vite serves the React app from `index.html`. The app uses strict TypeScript, Tailwind CSS 4 and Tone.js.

| Command                      | Purpose                                                                 |
| ---------------------------- | ----------------------------------------------------------------------- |
| `npm run dev` or `npm start` | Start the development server on [localhost:3000](http://localhost:3000) |
| `npm run typecheck`          | Check application, test and configuration types                         |
| `npm run lint`               | Run ESLint                                                              |
| `npm run format:check`       | Check formatting with Prettier                                          |
| `npm run format`             | Apply Prettier formatting                                               |
| `npm test`                   | Run Vitest once                                                         |
| `npm run test:watch`         | Rerun unit tests on changes                                             |
| `npm run test:e2e`           | Build and test the production bundle in Chromium with Playwright        |
| `npm run build`              | Type-check and create the production bundle in `dist/`                  |
| `npm run preview`            | Serve the production bundle locally                                     |

Before the first browser test, run `npx playwright install chromium`. Playwright uses port 4173, so stop any running preview server before testing.
