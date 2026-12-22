# softserve: specification

Describe some software, watch it get built, try it, download the folder. No accounts, one free-tier Gemini key, no money.

## 1. What it makes

- **web**: `index.html`, `styles.css` and ES modules under `src/`. No dependencies, no build step, no network. Opened by any static server.
- **python**: a standard-library command-line program or library. `main.py` is the entry point and exposes `main(argv)`.
- Anything else (native apps, servers, databases, paid APIs) is narrowed to the nearest of these, and the narrowing is listed as a non-goal.

## 2. Limits

| Limit | Value |
|---|---|
| Request, including attachment | 12 to 24,000 characters |
| Attachment | 1 file, 100 KB, plain text |
| Requirements | 3 to 8 |
| Questions | 0 to 3 |
| Source files | 2 to 8 |
| One source file | 600 lines |
| Attempts per gate | 3 (first try plus 2 retries, each told what failed) |
| Repair rounds | 2, plus 1 after review |
| Model calls per run | 24 |

## 3. Pipeline

The state machine is code. A stage starts only when the previous artifact passed its gate. Every retry carries the gate's problems and, on the last attempt, asks for a stronger model.

1. **Spec** (model, JSON). Gate: schema; 3-8 requirements with unique ids `R1..`; each statement contains "must" and has given/when/then; exactly one of `quote` and `assumption`; every quote is found in the request (case, whitespace and quote marks normalised); no placeholder words (TBD, TODO, "as appropriate", "etc."); no near-duplicate requirements; questions have 2-4 options and a valid default.
   - If there are questions the run pauses in `asking`. Answers, or the defaults, become `decisions`. No model call.
2. **Plan** (model, JSON). Gate: safe relative paths, no case-only duplicates; allowed extensions for the kind; `index.html`, `styles.css` and `src/main.js` present for web, `main.py` for python; import graph resolves, names match the target's exports, no cycles; every requirement is owned by a file, and no unknown ids; at least one `pure` module with exports; web plans have unique kebab-case UI ids. Test files may not be planned.
3. **Tests** (model, separate context, never sees code). JSON for UI and CLI checks, delimited files for unit tests. Gate: every requirement has a check; unit tests import only planned exports of `pure` modules, and `node:test` and `node:assert/strict` (web) or `unittest` (python); UI targets exist in the plan; every UI check has an `expect` step; every unit test asserts. Then a **red check**: the unit tests run against stubs generated from the plan and must fail, but not by syntax or import error. A test that passes against stubs is dropped as hollow. The suite is hashed; the hash is compared before every verify.
4. **Build** (model, one writer). Code splits the files into batches of at most 4 in dependency order; each batch sees the finished files. Gate per file: arrived whole, parses, exports what was planned, imports only what was planned, no undeclared files, no placeholder comments ("rest of code"), no remote URLs, planned UI ids present in the HTML or created in a script. Only failing files are requested again.
5. **Verify** (code). Static, then unit, then boot (no uncaught error, something visible), then UI or CLI checks. Failures go to **repair**: the model names a root cause and returns search/replace blocks or whole files. It may instead dispute a test; a separate **judge** call sees only the spec, plan and that test. An upheld dispute marks the check `disputed`, never passed. After each round the better snapshot is kept (fewest failures by layer: static, boot, unit, ui/cli). Stops early when the failure set and the files are unchanged.
6. **Review** (model, clean context). Gets spec, files and results. Each finding needs an exact quote; code drops findings whose quote is not in the file. High findings get one repair round and a full re-verify; a worse result is rolled back. Low findings are only reported.
7. **Package** (code). Adds `README.md`, `SPEC.md`, `REPORT.md`, tests, and `package.json` for web. The report is written from recorded facts: each requirement as shown, failed or not checked; decisions; disputed tests; open findings; models used; calls made.

A run that ends with failures still delivers its best snapshot, labelled plainly. It never says "all passed" unless every check passed and every requirement has a passing check.

## 4. File text format

```
=== FILE: src/main.js ===
...contents...
=== END FILE ===
```
Repairs may use, inside a FILE block marked `=== EDIT: path ===` … `=== END EDIT ===`:
```
<<<<<<< SEARCH
old
=======
new
>>>>>>> REPLACE
```
The parser strips an outer markdown fence, accepts a missing end marker when another file starts, and reports a last file with no end marker as truncated. SEARCH must match exactly once: exact first, then ignoring trailing whitespace and indentation.

## 5. Server

`POST /api/step` with `{role, payload, strong, skip}`, validated by zod. The server owns all prompts, so it is not an open proxy. It answers with server-sent events: `model`, `text` (delta), `done` (`truncated`, usage), `error` (`kind`, message), and a comment every 10 s.

- **Ladders.** Strong: 3.8 Flash, 4 Hydrogen, 3.6 Flash, then the lite pair. Fast: 3.5 Flash-Lite, 3.1 Flash-Lite, then 3.8 Flash. Plan, build and repair start strong; the rest start fast.
- A model is abandoned on 429, 5xx, or no first byte in 25 s (no thought or text), and the next one is tried. The client remembers failures: 2 minutes for busy, until midnight Pacific for a daily quota. Once text has been sent, a dropped stream is an error and the client retries the step.
- Region: requests from the EEA, UK and Switzerland get `region`, because Google's free tier may not serve them.
- Rate: 40 steps per 10 minutes per address, in memory, best effort.
- The key is only ever in the server environment and the `x-goog-api-key` header.

## 6. Runner

An `<iframe sandbox="allow-scripts">` with `srcdoc`, never `allow-same-origin`. Its policy blocks all network except the Pyodide CDN for python. Modules load through an import map of data URLs. Before running, acorn adds a guard to every loop that throws after 2 s; downloaded files are untouched. `localStorage`, `sessionStorage`, `alert`, `confirm` and `prompt` have stand-ins. Unit tests run in a worker inside the frame and are terminated after 10 s (python 40 s, plus loading). Results come back by `postMessage`, accepted only from that frame with that run's nonce.

## 7. Interface

One page, three states.

- **Start**: name, one sentence, a text box, attach or drop a file, three example requests that fill the box, a one-line notice (Google may use what you send; leave out anything private).
- **Building**: the request, the seven stages with the current one named and "step N of 7", what is being written now, elapsed time, Stop. The spec's requirements appear as soon as they exist and later gain their status. The detailed log is collapsed. Questions appear as choices with the default selected and one button.
- **Done**: a plain verdict line, Preview / Code / Report, Download. Python programs get a run panel (arguments, input, output) instead of a page preview.
- Separate messages for busy, daily quota, region, failed and offline. Saved after every step in IndexedDB; reopening the page offers to continue.
- Works at 360 px, by keyboard, with a `role="status"` line for stage changes and reduced motion respected.

## 8. Tests

Vitest for gates, parser, ladder, packaging and the state machine (with a scripted model and runner). Playwright runs the real runner in Chromium and WebKit, and one full build against a stubbed `/api/step`. A live run against Gemini is a manual script.
