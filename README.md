# softserve

Describe some software in plain words, watch it get built, try it, and download the folder.

**Live: https://softserve-david.vercel.app** (free tier, shared daily allowance, not available from the EEA, UK or Switzerland)

![A finished build with its preview](docs/screenshots/result.png)

## What it does

1. You write a request in a chat box. You can attach one plain-text file (`.txt .md .markdown .json .yaml .yml .csv`), which is checked for its type, size and encoding before anything is sent.
2. It may ask up to three questions, each with a default answer.
3. Seven stages run: spec, plan, tests, build, verify, review, package.
4. You get a zip with the source, its tests, a README, the spec and a report. Web programs also get a live preview. Python programs get a panel to run them in.
5. You can then ask for a change. The same folder is edited, and you can undo it.

It makes two kinds of software: **web pages** (plain HTML, CSS and ES modules, with nothing to install) and **Python command-line programs** (standard library only). Anything else is narrowed to the nearest of these, and the report says so.

## How it works

The rules are code. The model is called only to think or to write.

| Stage | Model writes | Code decides |
|---|---|---|
| Spec | requirements, questions | each requirement quotes your request or names an assumption; quotes are looked up in your text |
| Plan | files, exports, a look | every requirement has a file, imports resolve, no cycles |
| Tests | unit tests and click-through checks, without seeing any code | every requirement has a check; checks that pass on an empty program are thrown out |
| Build | the files, one writer | each file is whole, parses, exports what was planned, loads nothing remote |
| Verify | repairs, or a dispute that a test is wrong | runs everything for real; keeps the best version; at most two rounds |
| Review | findings | drops any finding whose quoted code does not exist; undoes a fix that makes things worse |
| Package | nothing | writes the report from recorded results |

Each run may make at most 24 model calls. Those seen so far used 5 to 8.

### Changing what was made

Under the result is a box that asks "What should change?". A change does not start again:

1. One call writes a small edit spec: the requirements that are new or different, and the files to edit or add. It takes the place of the spec and the plan. Code merges it into both, and checks the result by the same rules.
2. New checks are written only for those requirements. The old checks stay, so they catch a change that breaks something.
3. The files are edited in place. An edit that does not fit is thrown away whole and asked for again.
4. The program is run, repaired, reviewed and packaged as before.

The version before the change is kept until the next one, so a change that fails, or that you do not like, can be taken back.

```
browser                                  server                Google
state machine, gates, saved run   --->   /api/step   --->      Gemini, free tier
sandboxed frame runs the code            prompts, key, model fallback
```

The browser runs the pipeline because the generated code has to run there anyway: it is free, and it needs no second service. Generated code runs in a sandboxed frame with an opaque origin and no network, except that Python programs load Pyodide from a CDN. Runs are saved in your browser, so a closed tab can pick up where it stopped.

The full design is in [SPEC.md](SPEC.md), the choices and why in [DECISIONS.md](DECISIONS.md), and what the research did and did not change in [docs/BRIEF.md](docs/BRIEF.md).

## Run it locally

Node 24 or newer and pnpm. Get a free key from Google AI Studio.

```sh
pnpm install
cp .env.example .env.local     # add your GEMINI_API_KEY
pnpm dev                       # http://localhost:3400
```

```sh
pnpm typecheck && pnpm test
pnpm exec playwright install chromium webkit
pnpm e2e                       # builds and starts the site itself; uses no Gemini calls
node scripts/live.mjs http://localhost:3400 /tmp/out tea   # one real build; uses your daily allowance
```

`/dev/ui` and `/dev/runner` are the pages those browser tests drive. They use made-up data and are part of the deployed site.

## What has been checked

On 22 December 2026:

- 287 unit tests, and 170 browser tests in Chromium and WebKit. Five of those (run in each browser) drive whole builds or changes from recorded model answers.
- For the first version, ten real builds with Gemini over three rounds, three of them on the live site: a tea timer, a habit tracker, a CSV summary (each built more than once), a snake game, a recipe scaler and a notes tool. All ten finished, in 59 to 125 seconds, with 5 to 8 model calls each.
- Twelve real changes to five of those programs. Eight finished, in 24 to 79 seconds with 3 to 8 calls; no earlier check broke, and seven of the eight ended with every counted check passing. One impossible request was refused with the reason. One failed because it asked for something the program already had, which the page now says. Two were cut off by the site's own limit per address, because several ran at once.
- Eight more builds, made to have something to change, took 35 to 151 seconds. One of them ended with two checks failing, and a change asking for a fix repaired it.
- Nine of the ten builds ended with every counted check passing. The other failed one check because of a fault in softserve, since fixed (D12 in [DECISIONS.md](DECISIONS.md)).
- The downloaded folders' own tests pass outside softserve, for every build where they were run.
- Three builds ended with serious review findings still open, which the result page and the report say.

Six small programs are a small sample. It shows that the process works, not how often it will.

## Known gaps

- **Passing is not proof.** The same family of models writes the code, the tests and the review. The report says "passed their checks", never "correct".
- **Serious findings can stay open.** If a fix after the review makes a check fail, it is undone and the finding is listed in the report.
- **The free allowance is small** and shared by everyone using the site. When it runs out, builds pause until midnight Pacific.
- **Google may train on what is sent** on the free tier. The page says so.
- Python results could be forged by generated code that sets out to do it, since it shares an interpreter with its test runner.
- Only the newest run is stored, with one version before it. Undo goes back one change, not further.
- A change of looks alone gets no check of its own. The earlier checks still run.
- A change cannot turn a web page into a Python program or the other way round.
- Firefox is untested.
- Research figures in `research/` were often read through a summariser, and many come from older models. They set starting points only.

## How it was built

Twelve research agents wrote the cited reports in [`research/`](research). From those came one specification, reviewed twice before any code. Five agents then built separate slices against a shared set of types, and an independent review of the joined code found 13 faults, all accepted. Coding agents (Claude) did the work; the generated software is written by Gemini.
