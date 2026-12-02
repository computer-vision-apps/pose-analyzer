# Local checks

December 1, 2026 · Windows 11 Home x64 build 26300 · AMD Ryzen 7 7840HS · Node 22.13.1 · npm 10.9.2 · Python 3.13.15 · Edge 158.0.4370.45 · Chrome 158.0.8127.38.

Built from `d3a325a`, descended from remote main at `cdd366d`. The following verification record adds documentation and a trailing-newline cleanup with no runtime change.

| Check | Command or input | Result |
| --- | --- | --- |
| Frozen dependencies | `npm ci` and hash-pinned pip install from the three lockfiles | Passed in a separate clean checkout |
| Static build | `npm run build:static` | Passed, including a fresh model download in the clean checkout |
| Build comparison | SHA-256 of sorted per-file digests and relative paths | All 12 files matched across the two checkouts |
| TypeScript and lint | `npm run build:static`, `npm run lint` | Passed |
| Web unit tests | `npm test` | 31 passed |
| Python lint and types | `python -m ruff check backend tests tools exercises`, `python -m mypy backend` | Passed |
| Python tests | `python -m pytest --cov=backend.pose --cov-branch --cov-fail-under=95` | 24 passed and 4 subtests passed. Counter coverage 95.28% with branch measurement enabled |
| Model and dependency checks | `python -m backend.cli setup-model`, `python -m pip check`, `npm audit --audit-level=moderate` | Passed. npm reported zero advisories |
| Browser and local API | `npm run test:web`, FastAPI on port 8070 | 9 passed in Edge, including capability isolation, keyboard, axe, camera stop and no media upload |
| Static browser | `POSE_STATIC=1` and the browser command in the architecture guide | 8 passed in Edge and 8 in Chrome via `POSE_BROWSER=chrome` |
| Local project subdirectory | Served `dist/` under `/pose-analyzer/` and blocked requests outside that path | Demo and browser video inference passed in Chrome |
| Local response headers | `curl -I` on the preview HTML and WASM | HTTP 200, Content Security Policy and self-only camera policy. WASM served as `application/wasm` |
| Paired evaluation | Captured `fixtures/blank.mp4` with `node tools/measure-browser.mjs fixtures/blank.mp4 162 103`. Scored it with `python -m backend.evaluate --labels .local/paired-smoke/synthetic.json --browser-dir .local/browser` | Generated no-person control. Zero reps and zero assessable time in both detectors and both threshold settings |
| Scripted replay | `python -m backend.evaluate`, `python -m backend.cli demo` | Passed. The demo has one estimated rep and 5.1 seconds assessable out of 6 |
| Reader exercises | `python -m pytest exercises -m exercise` | Five intentional failures at the unfinished functions. Normal checks exclude them |
| Secret patterns | Searched tracked text and available Git blobs for private-key, GitHub-token and AWS-key patterns. Tested positive and negative controls | Zero matches for these patterns. Binary files and other secret formats were outside this check |
| Documentation | Relative file and anchor checks, external URL requests, banned-term search and reviewed screenshots | Links resolved. Search matches were path names, a literal API response and a literal test selector |
| Publication and hardware | Hosted CI, public hosting, physical cameras, mobile playback and manual screen-reader checks | Not run |

The build has 36,241,040 bytes across 12 files. Its manifest digest is `4a22043cca6d3be24e3bc840fef2c9d46cdfc6de74e0aff4fa20f7ab139a35aa`. The manifest uses one line per file in path order, with lowercase SHA-256, two spaces, the slash-delimited relative path and LF.

The [recorded measurements](evaluation.md) specify the three licensed inputs, browser throughput, parity and study limits. The camera browser tests use generated frames. Permission-error tests inject the corresponding browser exceptions.
