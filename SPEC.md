# softserve: specification

Describe some software, watch it get built, try it, download the folder. No accounts, one free-tier Gemini key, no money.

## 1. What it makes

- **web**: `index.html`, `styles.css` and ES modules under `src/`. No dependencies, no build step, no network. Opened by any static server.
- **python**: a standard-library command-line program or library. `main.py` is the entry point and exposes `main(argv)`.
- Anything else (native apps, servers, databases, paid APIs) is narrowed to the nearest of these, and the narrowing is listed as a non-goal.

## 2. Limits

| Limit | Value |
|---|---|
| Request, attachment included | 12 to 24,000 characters |
| Attachment | one file: `.txt .md .markdown .json .yaml .yml .csv`, non-empty, no NUL or other binary bytes, strict UTF-8; not read at all above 200 KB |
| Requirements | 3 to 8 |
| Questions | 0 to 3 |
| Source files | 2 to 8 |
| One source file | 600 lines |
| Attempts per gate | 3 (first try plus 2 retries, each told what failed) |
| Repair rounds | 2, plus 1 after review |
| Judge | 1 call per round, 1 dispute per call |
| Model calls per run | 24; from call 22 no new repair or review starts |

Allowed files. web: `index.html`, `styles.css`, `src/**/*.js`, `*.svg`, `*.json`. python: `*.py`, `*.txt`, `*.json`, `*.csv`.

## 3. Pipeline

The state machine is code. A stage starts only when the previous artifact passed its gate. **Gates repair before they reject:** clamp a default index, keep the first 3 questions, renumber requirement ids, slugify slugs, drop exact duplicates and unused planned imports, all without a model call. Only missing or wrong content causes a retry, which carries the problems. The last attempt sets `strong` and avoids the model that just failed.

1. **Spec** (model, JSON). Gate: schema; 3-8 requirements `R1..`; each has "must" and given/when/then; exactly one of `quote` and `assumption`; every quote is found in the request (case, whitespace, quote marks normalised). Placeholders are `TBD`, `FIXME`, `TODO:` matched case-sensitively, never inside `quote` or `title`. Vague words and near duplicates are notes only.
   - With questions, the run pauses in `asking`. Answers or defaults become `decisions`. No model call.
2. **Plan** (model, JSON). Gate: safe relative paths, allowed extensions, no case-only duplicates; `index.html`, `styles.css`, `src/main.js` for web, `main.py` for python; imports resolve to planned exports, no cycles; every requirement is owned by a file; at least one `pure` module with exports; for web, one of eight named looks, whose exact colours, type and layout rules the builder then receives; web UI ids unique and kebab-case. Test files may not be planned.
3. **Tests** (model, separate context, never sees code). Gate: every requirement has a check; unit tests import only planned exports of `pure` modules plus the allowed test API; UI targets are planned; every UI check has an expectation, and one after an interaction if it interacts; CLI runs expect something, and can name text that must not be printed. The writer is told to test what a limiting word in the request rules out ("only", "each numeric column"). The writer is asked to cover the edge cases under the requirement each belongs to; the report lists them as asked for, not as proven. Then the **red check**: every unit test runs against both stub sets, and is hollow only if it passes on both. UI checks run against the plan's HTML shell with empty scripts, CLI checks against a `main` that prints nothing; any that pass are hollow. Hollow checks go in `excluded`. A requirement left with nothing is "not checked", not a gate failure. The suite is hashed and the hash compared before every verify.
4. **Build** (model, one writer). Batches of at most 4 files in dependency order; each batch sees the finished files. Gate per file: arrived whole, parses, has the planned exports, no undeclared files, no "rest of the code" placeholders, no remote loads (`src`, `<link href>`, `import`, `fetch`, CSS `url()` and `@import`; the `www.w3.org` namespaces and plain links are fine). Imports may use any existing export of a planned file, and any stdlib module in python; unplanned ones are notes. UI ids are checked once after the last batch, as notes. Only failing files are requested again.
5. **Verify** (code): static, boot, unit, then ui or cli. If static fails to load, later layers are `skipped`. Failures go to **repair**: root cause, then edits or whole files. It may dispute a test instead; the **judge** sees only spec, plan and that test. An upheld dispute goes in `excluded` as `disputed`. The best snapshot is kept, compared by failures in static, boot, unit, ui/cli order, a skipped layer ranking below any run layer. Stops early when neither files nor failures changed.
6. **Review** (model, clean context). Each finding needs an exact quote; code drops those whose quote is not in the file. High findings get one repair round and a full re-verify; a worse result is rolled back. Low findings are reported only.
7. **Package** (code). See section 8.

| Exhausted | Result |
|---|---|
| spec or plan | `failed`, problems shown |
| tests | continue with the valid checks; the rest are "not checked" |
| build | keep whole files, set `best`, go to verify, `endedEarly: "build"` |
| repair does not apply | counts as a round; its problems go to the next one |
| judge | the check stays failed |
| review unreadable or refused | "not reviewed" |
| Gemini refuses during repair | package the best snapshot, and say why |
| red check cannot run | retried once, then stated in the report |
| call 22 | package the best snapshot, `endedEarly: "calls"` |

### Changing a finished version

A change is a new run that starts from a finished one, with its own calls, log and limits. It keeps the spec, plan, tests and files, and stores the version before it as `previous` (one level).

1. **Change** (model, JSON; shown as "Plan the change"). It sees the spec, plan, code, the checks that fail now, the open review findings and the request for the change, and answers with the difference: `summary`; new or changed `requirements`, `removedRequirements`; new or changed `files`, `removedFiles`, `removedExports`; the same for `ui`; the full `edgeCases` and `nonGoals`; a new `visualDirection` only if another look is asked for; or `cannot` with a reason, which ends the run as `failed`. Code numbers new requirements, keeps whatever an entry leaves out, and puts the merged plan through the plan gate. Quotes are looked up in the change request. Limits: 20 requirements, 14 files, a request of at least 3 characters.
2. **Tests** (model), only for the new and changed requirements; skipped if there are none. Checks for other requirements are dropped. Old checks are kept unless their requirement changed or they name something no longer planned. The red check runs on all of them.
3. **Edit** (model): EDIT blocks for existing files, FILE blocks for new ones. Rejected as a whole if a block does not apply, a new file is missing, nothing changed, or a file has a fault the earlier version did not have.
4. Verify, review and package as above.

If the change or edit gate runs out of attempts, the run is `failed` and the version before is one click away.

## 4. Model output formats

Spec, plan, judge `{"upheld","reason"}` and review `{"findings":[...]}` are JSON. An outer markdown fence is always tolerated.

Files:
```
=== FILE: src/main.js ===
...contents...
=== END FILE ===
```
A missing end marker is accepted when another block starts. A last file without one is truncated.

Tests: one checks block, then FILE blocks for unit tests.
```
=== CHECKS ===
{"ui": [...], "cli": [...]}
=== END CHECKS ===
```

Repair: `ROOT CAUSE: one line`, then any mix of top-level FILE, EDIT and DISPUTE blocks.
```
=== EDIT: src/main.js ===
<<<<<<< SEARCH
old
=======
new
>>>>>>> REPLACE
=== END EDIT ===
=== DISPUTE: <check id> ===
why the test contradicts the spec
=== END DISPUTE ===
```
SEARCH must match exactly once: exact first, then ignoring indentation and trailing whitespace.

### Unit tests
- web: `tests/<name>.test.js`, importing `../src/x.js`, `node:test` and `node:assert/strict`. Allowed API: `test`, `it`, `describe`, `beforeEach`, `afterEach`; assert `ok, equal, notEqual, deepEqual, notDeepEqual, strictEqual, deepStrictEqual, throws, doesNotThrow, rejects, match` and `assert(...)`. Titles start `R<n> `.
- python: `tests/test_<name>.py`, `unittest`, importing from the project root. Methods are `test_R<n>_<words>`.
- Check ids are `unit:<title>` for web and `unit:<method>` for python, `ui:<name>`, `cli:<name>`, `static:<path>` and `boot:start`. Titles are unique across the suite; `describe` names are not part of the id.
- The runner reads `requirement` from that prefix. A test file that will not load gives one result, `unit:<path>`, cause `load`.
- python `main(argv)`: `argv` excludes the program name; returns an exit code (None is 0); `SystemExit` is honoured; the file ends with `if __name__ == "__main__": sys.exit(main(sys.argv[1:]))`.

## 5. Server

`POST /api/step` with `{role, payload, strong, skip}`, validated by zod. The server owns all prompts, so it is not an open proxy. It answers with server-sent events: `model`, `text` (delta), `done` (`truncated`, usage), `error` (`kind`, message), and a comment every 10 s.

- **Ladders.** Strong: 3.8 Flash, Helium, 4 Hydrogen, then the lite pair. Fast: 3.5 Flash-Lite, 3.1 Flash-Lite, then 3.8 Flash. Plan, build, repair, change and edit start strong; the rest start fast.
- A model is abandoned on 429, 5xx, or 20 s with neither thought nor text (thought summaries are switched on so a thinking model shows life; they are never forwarded). The whole ladder gets 75 s to produce a first byte. `maxDuration` is 300.
- The client remembers failures: 2 minutes for busy, until midnight Pacific for a daily quota, and sends them as `skip`. If every model is skipped or fails for quota, the kind is `quota`. Once text has been sent, a dropped stream is an error; the client retries the step twice, avoiding that model.
- Region: requests from the EEA, UK and Switzerland get `region`, because Google's free tier may not serve them.
- A request body over 700,000 characters is refused.
- Rate: 40 steps per 10 minutes per address, in memory, best effort.
- The key is only ever in the server environment and the `x-goog-api-key` header.

## 6. Runner

An `<iframe sandbox="allow-scripts allow-forms">` with `srcdoc`, never `allow-same-origin`. Policy: `default-src 'none'`, inline and data scripts and styles, data and blob images, `worker-src data: blob:`, `form-action 'none'`; python adds `https://cdn.jsdelivr.net` to `script-src` and `connect-src`, and `'wasm-unsafe-eval'`.

- Preview modules load through an import map of data URLs. Checked pages use blob modules made inside the frame.
- Workers are `new Worker("data:text/javascript,...", {type: "module"})`. Import maps do not reach workers, so specifiers are rewritten to nested data URLs in dependency order. The two node modules map to shims. Pyodide only starts in this kind of worker.
- **Loop guard.** acorn adds a guard to every loop. It counts continuous synchronous time and throws after 2 s; the clock resets after every `await`, `yield` and `for await` step. Python relies on the worker being terminated.
- Limits: unit tests 10 s, python 40 s plus loading, one UI check 15 s.
- Stand-ins: `localStorage`, `sessionStorage`, `alert`, `confirm` (true), `prompt` (its default or "").
- `ui()` returns `boot:start` first, even with no checks: no uncaught error, something visible. `expect*` polls for up to 1 s. What must not appear is matched as whole words, so "age" does not match "average". `type` sets the value and fires `input` and `change`. `press` Enter in a form field submits the form unless keydown was cancelled; Enter or Space on a button clicks it.
- Results arrive by `postMessage`, accepted only from that frame with that run's nonce. Tested web code has no `postMessage` of its own. Python shares one interpreter with its runner, so code that sets out to forge a result there could.
- An uncaught exception always fails a CLI check, whatever exit code was expected.

## 7. Interface

One conversation. The visitor's request is a message; the build, its questions and the result are replies. A composer at the bottom holds the text box, Attach and Send.

- **Empty**: name, one sentence, three example requests that fill the composer, the file rules beside Attach, and a notice: "Google may read and train on what you send. Leave out anything private."
- **Questions**: a fieldset of radios per question, default selected, plus "Something else" with a text field. One button: "Build it".
- **What I will build**: kind, summary, requirements, assumptions, non-goals. Appears with the spec. Requirements later show passed, failed or not checked, in words.
- **Building**: "Step N of 7", the stage name, what is being written, elapsed time, "Usually 1 to 3 minutes. Keep this tab open; you can come back if it closes.", Stop. The log is collapsed.
- **Result**: the verdict, Download, and tabs Preview / Code / Report. Python has a run panel pre-filled from the first passing CLI check.
- **After a result**: "Start a new request", and a second composer, "What should change?", between the verdict and the tabs. Sending it adds the text to the conversation and runs six steps instead of seven ("Plan the change" replaces two). The result then has "What changed" and "Undo this change", and says so if a check that passed before now fails.
- A change that fails, is stopped or was left unfinished offers "Back to the last version", which puts the text back in the box. "Start over" is not offered there.

Verdict wording: "7 of 8 requirements passed their checks." Never "all correct". A serious review finding that is still open is said right below it. Below it: "The checks were written by the same AI, so try it yourself too."

| Situation | Message says | Kept | Actions |
|---|---|---|---|
| busy, rate, network, server | Gemini is busy, or the connection dropped; retrying in N s | everything | Retry now, Stop |
| quota | today's free allowance is used up; resets at local time T | everything | Download what exists, Start over |
| region | Google's free tier is not available where you are | the text | none |
| blocked | Gemini declined this request | the text | Edit request, Download what exists |
| input | the exact problem | the text | Edit request |
| stopped | You stopped this build | everything | Continue, Download what exists, Start over |
| calls | stopped at the call limit; here is the best version | best snapshot | normal result |
| failed | could not turn this into a workable plan, and why | the text | Edit request, Try again |
| reopened | You have an unfinished build | everything | Continue, Start over |
| another tab has it | This build is running in another tab | everything | Continue |
| storage fails | progress cannot be saved in this browser | the run in memory | none |

"Download what exists" appears only when there is a snapshot. Accessibility: reflows at 320 px; a `role="status"` region that exists from the start announces stages, questions, errors and the verdict; focus moves to a new question or result; ARIA tabs with arrow keys; the frame has a title; targets are at least 24 px; status never by colour alone; reduced motion respected. A file dropped anywhere on the page is caught.

## 8. Package

`<slug>.zip` holds one `<slug>/` folder: the source, `tests/`, `README.md`, `SPEC.md`, `REPORT.md`. Web adds `package.json` (`"type":"module"`, `node --test`) and `open-me.html`, a single-file copy that works by double-click, since browsers block modules opened from disk. Python adds `tests/__init__.py`.

The report is written from recorded facts: each requirement as passed, failed or not checked; decisions with alternatives; assumptions and non-goals; excluded tests and why; open findings; whether review ran; models used; calls made. Any requirement whose checks all pass, with at least one, counts as passed.

## 9. Tests

Vitest for gates, parser, ladder, packaging and the state machine (with a scripted model and runner). Playwright runs the real runner in Chromium and WebKit, opens `open-me.html` from disk, and does one full build against a stubbed `/api/step`. A live run against Gemini is a manual script.

## 10. Slices

Who built what, when the work was split between agents.

| Slice | Owns |
|---|---|
| S1 gates | `src/lib/gates/`, `tests/gates/` |
| S2 server | `src/app/api/step/`, `src/server/`, `src/lib/client/` (`createCallStep(): CallStep`), `tests/server/` |
| S3 runner | `src/lib/runner/` (`createRunner(): Runner`, `singleFile(files, title): string`), `src/app/dev/runner/`, `e2e/runner*` |
| S4 engine | `src/lib/engine/` (`createEngine`, `createStore`, `packageRun`, `zipFolder`), `tests/engine/` |
| S5 interface | `src/app/page.tsx`, `layout.tsx`, `globals.css`, `src/components/`, `e2e/ui*` |
