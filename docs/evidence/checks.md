# Local checks

December 3, 2026 · Windows 11 Home x64 build 26300 · AMD Ryzen 7 7840HS · Node 22.13.1 · npm 10.9.2 · Python 3.13.15 · Edge 158.0.4370.45.

Branch `v3/fixes`, started from `origin/main` at `ff89e16` (fetched that day; no newer commit on main). Code verified at `c9dcdcc`. This record and its commit change documentation only. Nothing has been pushed, so **no hosted CI run exists for these commits**.

| Check | Command or input | Result |
| --- | --- | --- |
| Starting point | `git fetch origin`, `git merge-base --is-ancestor` for `ff89e16` and `origin/main` | Both are ancestors of the branch. Ports 8070 and 5180 were free |
| Frozen dependencies | `npm ci` in a fresh clone of the branch | Passed, 0 vulnerabilities reported. The hash-pinned Python install was not repeated: the existing virtual environment was used |
| Static build | `npm run build:static` in the fresh clone, with no local model copy | Passed. The model was fetched and hash-verified. 12 files, 36,241,802 bytes |
| Lint and unit tests | `npm run lint`, `npm test` in the fresh clone | Lint clean. 38 tests passed |
| Python lint and types | `python -m ruff check backend tests tools exercises`, `python -m mypy backend` | Passed. 13 source files |
| Python tests | `python -m pytest --cov=backend.pose --cov-branch --cov-fail-under=95` | 54 passed and 4 subtests passed. Counter coverage 95.34% against a 95% gate |
| Coverage of new Python modules | `--cov` on each module with branches | `sidebyside` 97%, `import_annotations` 97%. `evaluate.py` is 70%: its new code is covered, but `paired()` and `main()` need real detector output and are not. Measured, not gated |
| Browser suite, static | `npm run test:static` in the fresh clone, Edge, 1 worker | 19 passed in 59 s |
| Browser suite, with API | `python -m uvicorn backend.app:app --host 127.0.0.1 --port 8070`, then `npx playwright test` | 17 passed, 3 skipped (the three tool-measurement specs need the static build). Includes the API test with `count_status` |
| 320 px at 200% text | `review.spec.ts` "narrow reflow" and "wide font", `count.spec.ts`, `journeys.spec.ts` | Passed in Edge. Before the fix the wide-font test failed with scrollWidth 339. **Linux Chromium: not run** (no Linux browser here). The hosted failure it reproduces measured 329 |
| Test sensitivity | Removed the cancel button's abort call, rebuilt, ran the cancel journey | The journey failed, then passed after restoring the source |
| Three licensed clips | `tools/measure-browser.mjs`, one clip at a time from a clean build | All three finished. Counts, tracked time and timing in the [evaluation](evaluation.md) |
| Browser against native | `python -m backend.sidebyside` on the three clips | Passed. Results in the [side-by-side report](side-by-side.md) |
| Measurement diagnostics | Forced a 2.5 s budget on the blank clip, and a text file named `.mp4` | Timeout names clip, stage `inference` and 31 decoded frames. The bad file returns the app's message at once. Both exit 1 |
| Annotation tools | `tools.import_annotations`, `backend.evaluate --agreement`, `backend.evaluate --labels`, `backend.cli demo`, `backend.evaluate` on synthetic data | Passed. Overwrite and unblinded human labels are refused. The frame viewer `tools.annotate` needs a person and a display: **not run** |
| Documentation | Wording search with a positive control, 103 relative links and anchors, 9 external links, search for personal paths and addresses | No wording hits in README, docs or the model JSON. Links resolve (external: all HTTP 200). No personal paths or addresses |
| Secret patterns | Searched all lines added since `ff89e16` with a positive control | No matches for private-key, GitHub-token, AWS-key, API-key or Slack-token patterns. Other secret formats were not checked |
| Dependency audit, licenses | `npm audit` and a license inventory | **Not run** this round. No dependency was added |
| Hosted CI, publication | Push of `v3/fixes` and observation of the workflow | **Not run** (push needs the owner's confirmation) |
| Physical devices | Cameras, phones, Safari, screen readers | **Not run**. See [the checklist](physical-checks.md) |

The wording search is the one in the task brief, run over `README.md`, `docs` and `public`. A wider search of every non-ignored file except `AGENTS.md`, lock files and `.codex` found only the literal API error code `loopback_required` in `backend/app.py` (lines 62 and 65). It is part of the local API's response, so it stays.
