# Drum Machine

The app, lockfile and Vercel configuration live in `project/`. Run npm commands there. Use Node 24.15+ within the 24.x line and `npm ci`. See the [development guide](project/README.md) for individual commands.

## Choose a workflow

Use the relevant skills from [Addy Osmani’s Agent Skills](https://github.com/addyosmani/agent-skills) when available. The project works without the plugin. Follow the same checks manually if a skill is unavailable.

| Task                            | Skills                                                                              | Expected result                                                                            |
| ------------------------------- | ----------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| Define a feature                | `spec-driven-development`, `planning-and-task-breakdown`                            | Describe observable behavior, open questions and independently testable changes.           |
| Change audio or state           | `api-and-interface-design`, `test-driven-development`, `incremental-implementation` | Define the contract, reproduce the problem in a test and implement one change at a time.   |
| Investigate timing or rendering | `performance-optimization`                                                          | Measure the same pattern and tempo before and after the change.                            |
| Change controls                 | `frontend-ui-engineering`, `accessibility-engineering`                              | Check keyboard access, accessible names, pressed states and mobile layout.                 |
| Review and release              | `code-review-and-quality`, `ci-cd-and-automation`, `shipping-and-launch`            | Review the diff independently and verify the checks and deployment for the correct commit. |

## Protect playback

- Tone.js owns musical time. Schedule notes on the audio clock. React renders the controls and playhead.
- Keep live audio nodes, callbacks and timers out of application state. Each player owns a Zustand store in `project/src/store/`. Keep track data serializable and use stable track IDs for edits and audio routing. See the [Phase 2 design](docs/phase-2.md).
- Start audio from a user gesture. Dispose sequences, instruments and listeners when their owner is replaced or unmounted. Check repeated Play and Stop cycles for duplicate hits.
- Preserve playback position during live edits. Octave transposes the note while preserving the original instrument and pitch envelope.
- Cover logic with Vitest and audio changes with real Chromium playback. A signal check alone cannot prove that the correct instrument played or that timing was accurate.

## Verify and deliver

1. Run `npm run lint`, `npm run format:check`, `npm run typecheck`, `npm test` and `npm audit --audit-level=high`. Install Chromium once with `npx playwright install chromium`. Run `npm run test:e2e` to build and test the production bundle on port 4173.
2. Keep PRs small and target `master`. For dependent work, wait for the preceding merge and branch from updated `master`. Verify that the expected files landed before starting the next change.
3. Before merging, get an independent review and check GitHub Actions and the Vercel preview for the latest revision. Report failures or unavailable checks. Keep deployment credentials out of the repo.
4. After an authorized merge, verify that Vercel deployed the merge commit and the [live site](https://drum-machine-henna.vercel.app/) serves the expected build. Vercel builds from `project/` and publishes `dist/`.
