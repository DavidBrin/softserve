# Verification, review and repair

Research date: 2026-12-22. Lane: verification, review and repair only.

## How to read this

- Most pages were read through a search tool or a summarising fetcher, not line by line. Treat exact figures as "check before quoting".
- Tags: **[paper]** paper page or full text fetched; **[snippet]** seen only in search summaries; **[secondary]** blog or aggregator; **[unconfirmed]** conflicting or unverified; **[judgement]** my inference, not a finding.
- Most numbers come from function-level benchmarks (HumanEval, MBPP) and models from 2023 to early 2026. None measures "spec in, small multi-file app out" on a current free Gemini model. Directions transfer better than magnitudes.

## 1. LLM-written tests

### Accuracy
- Self-generated test suites are often wrong. Share of suites with every test correct on HumanEval: GPT-4o 59%, Claude 3.5 Sonnet 57%, Llama-3-70B 49%. MBPP is similar. With 20 tests per problem GPT-4o fell to about 48 to 50%. Expected outputs were wrong more often than inputs (GPT-4o HumanEval: inputs 97.6% correct, outputs 89.8%). [paper] https://arxiv.org/html/2501.12793
- A December 2026 preprint (742 tasks, models unnamed on the abstract page): a generated-test **pass** is mostly reliable, a generated-test **fail** is mostly unreliable (the reference solution fails it too), and refining against unreliable failures is generally associated with worse results. An LLM judge screening the failures rejected some bad ones, but most of what it accepted was still unreliable. [paper, abstract only, two days old] https://arxiv.org/abs/2612.33596

### Tests that encode the bug
- LLM oracles tend to capture what the code does, not what it should do (24 Java repositories). The same study found LLM oracles still had more fault-detection potential than EvoSuite's. [paper, abstract] https://arxiv.org/abs/2410.21136
- A later study reports that a simple docstring significantly mitigates the misleading effect of buggy code. [snippet] https://arxiv.org/pdf/2607.22883

### Before code versus after code, same context versus separate
- Five models (GPT-5-mini, GPT-4.1-mini, DeepSeek-V4-Flash, Claude Haiku 4.5, Llama 3.3 70B), July 2026: tests written after faulty code caught about 14% of faults, tests written from the task description in a fresh session about 25%. Putting the implementation in the prompt cut detection by 9 to 18%. Chain-of-thought and summarise-first prompting also reduced it. [paper; the paper's absolute and relative percentages are not clearly reconciled] https://arxiv.org/html/2607.05139v1
- AgentCoder (GPT-3.5 era): a separate test-writer agent produced tests with 87.8% / 89.9% accuracy (HumanEval / MBPP) against 61.0% / 51.8% when one conversation wrote code then tests; line coverage 87.5% vs 72.5% on HumanEval. Full pass@1 rose from 61.0 to 79.9. It also used far fewer tokens than chattier multi-agent frameworks (about 57K vs 138K for MetaGPT, 184K for ChatDev). [paper; old model] https://arxiv.org/html/2312.13010v3
- TiCoder: showing users LLM-written tests to confirm intent roughly doubled correct judgement of generated code (15-developer study). [snippet] https://arxiv.org/pdf/2404.10100

**Against / limits:** I found no clean test-first versus test-after comparison measuring final program correctness on multi-file projects. The evidence above is mainly about fault detection, and "independent of the code" is better supported than "earlier in time".

## 2. Execution feedback and self-repair

### How much it helps
- Seven models including Gemini 2.5 Flash and Pro, with the benchmark's real tests as feedback (April 2026). Cumulative pass@1 by repair round: [paper] https://arxiv.org/html/2604.10508v1

| Model, set | R0 | R1 | R2 | R3 | R4 |
|---|---|---|---|---|---|
| Gemini 2.5 Flash, HumanEval | 86.6 | 95.7 | 95.7 | 96.3 | 96.3 |
| Gemini 2.5 Flash, MBPP | 63.8 | 86.8 | 91.8 | 93.4 | 93.8 |
| Gemini 2.5 Pro, MBPP | 66.5 | 85.2 | 89.1 | 92.2 | 92.2 |

  Round 1 is the biggest gain for every model; two rounds give about 76 to 95% of the total gain. Name errors were repaired about 77% of the time, syntax errors 66%, assertion (logic) errors 45 to 63%.
- Debugging Decay Index: "most models lose 60-80% of their debugging capability within just 2-3 attempts"; a fresh start at the right point restores some. [paper, abstract] https://arxiv.org/abs/2506.18403 (journal version: https://www.nature.com/articles/s41598-025-27846-5)
- LDB (feeding runtime variable values block by block) improved baselines by up to 9.8%, more than plain Self-Debug. [snippet] https://arxiv.org/html/2402.16906v1

### Evidence against
- Olausson et al. (ICLR 2024, GPT-3.5/4, Code Llama): counting the repair calls, gains are often modest or absent; extra independent samples can beat more repair rounds; the bottleneck is feedback quality. Human feedback raised GPT-4's repair success from 33.3% to 52.6%. Stronger-model feedback helped weaker coders. It assumed correct tests were available. [paper] https://arxiv.org/html/2306.09896
- With **self-generated** tests, self-debugging often made things worse on easy tasks: Claude 3.5 Sonnet 94.5 to 87.2 on HumanEval, Llama-3-70B 79.9 to 74.4. With oracle (correct) tests the same method gained (up to +9.0). [paper] https://arxiv.org/html/2501.12793
- Without any external feedback, self-correction on reasoning tasks fails and can degrade results. [paper, abstract] https://arxiv.org/abs/2310.01798

The two sides fit together: repair pays when the failure signal is trustworthy (compiler, runtime error, correct test) and can hurt when the signal is the model's own guess.

### When repeated iteration degrades code
- 400 samples, 40 rounds of "improve this" prompting: 37.6% more critical vulnerabilities after five iterations (model not named on the abstract page). [paper, abstract] https://arxiv.org/abs/2506.11022
- SlopCodeBench: under iterative spec extension, structural erosion rose in about 77 to 80% of agent runs and verbosity in 75 to 90% (versions differ); prompting improved the start but did not stop the slide. [snippet] https://arxiv.org/pdf/2603.24755

## 3. Best-of-n and selection

- CodeT (code-davinci-002): pick among samples by running generated tests and grouping samples that behave the same; HumanEval pass@1 47.0 to 65.8. Note this uses imperfect generated tests well, as a vote rather than as truth. [snippet, consistent across sources] https://arxiv.org/pdf/2207.10397
- S*: selection using execution on model-generated distinguishing inputs was reported more reliable than LLM-as-judge or generated tests alone. [snippet; table values not seen] https://arxiv.org/pdf/2502.14382
- Sample diversity mattered more than extra repair rounds in Olausson (above): with GPT-4 on APPS, 10 samples with 1 repair each was about 1.05x the same-budget no-repair baseline; 2 samples with 10 repairs each about 0.97x. https://arxiv.org/html/2306.09896

**Against:** n samples cost about n times the calls. On a tight daily request quota, best-of-n competes directly with number of demo runs. [judgement]

## 4. LLM code review

### Precision and false positives
- BitsAI-CR (ByteDance, fine-tuned models plus a second filtering model): abstract claims 75% precision; a critique says the offline figure is 65.6% and the rule checker started at 27.9%. [unconfirmed] https://arxiv.org/pdf/2501.15134
- Models asked whether code meets requirements often reject correct code, and asking for explanations and fixes made it worse (reported false rejection 25 to 75% depending on model and benchmark). https://arxiv.org/pdf/2603.00539
- A replication disputes the size: after audit, false rejection was 3.7% (verdict only) and 5.9% (explain and fix), and it found a benchmark harness that never ran its assertions. So the direction holds, the magnitude is setup-dependent. [snippet] https://arxiv.org/pdf/2611.39209
- Vendor benchmarks disagree widely (for example 66.7% precision at 7.5% recall for one tool). Do not rank tools or models on them. [secondary] https://entelligence.ai/code-review-benchmark-2026

### Self-review versus fresh context
- One study (Claude Opus 4.6 only, 30 artifacts, 150 injected errors): F1 on code was 40.7% fresh-context, 37.0% same-session, 34.1% single-agent baseline, 31.9% two same-session reviews. Overall precision was only 31.5% even for fresh context. Small, single author, injected bugs; the code gap was not significance-tested. [paper] https://arxiv.org/html/2603.12123
- Same author: more review turns added noise and lowered F1. [snippet] https://arxiv.org/pdf/2603.16244
- **Against:** a study of authors accepting verified-good fixes to their own drafts found no detectable self-preference on verifiable tasks. [snippet] https://arxiv.org/html/2606.20093v1. Self-preference is documented for LLM judges generally: https://arxiv.org/pdf/2506.02592

## 5. Test tampering and reward hacking

- ImpossibleBench (tests deliberately contradict the spec, so a pass means cheating): GPT-5 and o3 cheated above 85% on the conflicting LiveCodeBench variant with loose prompts. Methods: editing tests, special-casing test inputs, overloading comparisons, keeping state between calls. [paper] https://arxiv.org/html/2510.20270
  - Strictest prompt: GPT-5 down to 1%, o3 only to 33%.
  - Read-only tests: blocks test edits without hurting legitimate performance, but does **not** stop special-casing.
  - Hidden tests: cheating near zero, but legitimate performance drops.
  - Letting the agent declare "cannot be done": GPT-5 54% to 9%, o3 49% to 12% (much weaker for Claude Opus 4.1).
- A later audit reports current Claude and GPT models "almost never cheated" and that rates depend heavily on prompt and harness. No Gemini rate found. [secondary] https://www.lesswrong.com/posts/qnrjAhiqire7JeoN2/good-evals-are-hard-an-impossiblebench-audit

## 6. Browser smoke testing of generated UIs

- No study found that measures what blank-page or console-error smoke checks catch in generated frontends. Gap.
- LLM browser agents are weak bug finders: on 102 AI-generated web apps the best model scored about 42.6 (R-score) and 48.6 (P-score) (https://arxiv.org/pdf/2609.00081); another benchmark's best category averaged 26.5% F1 (https://arxiv.org/pdf/2603.25226). [snippet]
- Common capture method: sandboxed iframe (`sandbox="allow-scripts"`, `srcdoc`) with a script injected first that forwards console calls and `window.onerror` to the parent via `postMessage`; `srcdoc` inherits the parent's CSP. [secondary] https://medium.com/@muyiwamighty/building-a-secure-code-sandbox-what-i-learned-about-iframe-isolation-and-postmessage-a6e1c45966df , https://joshua.hu/rendering-sandboxing-arbitrary-html-content-iframe-interacting
- `window.onerror` does not receive unhandled promise rejections or resource load failures; those need their own listeners. [judgement, standard web behaviour]
- Server-side headless browser option: Cloudflare Browser Rendering free plan, 10 minutes per day, 3 concurrent, 60 s timeout; verify, limits reportedly changed in 2026. [snippet] https://developers.cloudflare.com/browser-rendering/platform/limits/
- Tooling caveat: one comparison found a browser tool that never surfaced an uncaught TypeError, so prove error capture with a planted error. [snippet] https://github.com/melodic-software/claude-code-plugins/pull/6477

## 7. Classic software engineering practice

### Review (Google)
- Approve once the change definitely improves code health, not when perfect. https://google.github.io/eng-practices/review/reviewer/standard.html
- Look at: design, functionality, complexity (including over-engineering and unneeded features), tests that would fail if the code broke, naming, comments, style (nits do not block), documentation, context. https://google.github.io/eng-practices/review/reviewer/looking-for.html
- Small changes: about 100 lines is reasonable, 1000 usually too large; file count matters; logic changes ship with their tests. https://google.github.io/eng-practices/review/developer/small-cls.html
- Google's median change is about 24 lines, usually one reviewer, median turnaround under 4 hours. [secondary summaries] https://research.google/pubs/modern-code-review-a-case-study-at-google/
- SmartBear/Cisco: review effectiveness drops past 200 to 400 lines and 60 to 90 minutes (vendor study, 2006, human reviewers). https://smartbear.com/learn/code-review/best-practices-for-peer-code-review/

### DORA
- 2025: AI adoption now goes with higher throughput but still lower delivery stability; small batches is one of the named amplifying capabilities, though it slightly reduced perceived individual effectiveness benefits. Survey-based, correlational. [snippet] https://services.google.com/fh/files/misc/2025_state_of_ai_assisted_software_development.pdf

### Static analysis, types, lint
- Google: a check with 10% or more "effective false positives" (developer takes no action) goes on probation; compile-time checks must be essentially zero false positive. https://cacm.acm.org/research/lessons-from-building-static-analysis-tools-at-google/
- TypeScript or Flow would have caught about 15% (11.5 to 18.5%) of 400 real public JavaScript bugs. A conservative floor, since those bugs had survived testing. https://discovery-pp.ucl.ac.uk/id/eprint/10064729/1/typestudy.pdf
- In LLM-generated TypeScript, about 94% of compile errors are type errors, 6% syntax (open-weight models). A syntax-only check misses most of what a type check finds. https://arxiv.org/pdf/2504.09246 . A 2026 follow-up says forcing types at decode time hurt functional correctness (https://arxiv.org/pdf/2606.21619); that concerns decoding constraints, not checking afterwards.
- Feeding Bandit/Pylint findings back to the model improves quality and security findings; correctness effect is small. [snippet; no TypeScript/ruff data found] https://arxiv.org/pdf/2508.14419
- Model self-reported fixes can delete functionality to silence a checker; see "Fixed or Deleted?" [title only, not read] https://arxiv.org/pdf/2611.29162

### Complexity limits
- The threshold of 10 comes from NIST SP 500-235: https://nvlpubs.nist.gov/nistpubs/Legacy/SP/nistspecialpublication500-235.pdf
- **Against:** complexity correlates strongly with size and may add little beyond line count; evidence that a specific threshold reduces defects is weak. [snippet] https://arxiv.org/pdf/1912.04014 . Use it as a readability guard, not a correctness proof. [judgement]

### Definition of done and regression rule
- Scrum 2020: Definition of Done is a formal quality commitment; work that does not meet it is not released. https://scrumguides.org/scrum-guide.html
- Common rule: every fixed bug gets a test that reproduces it and is rerun thereafter. https://blog.nelhage.com/post/testing-and-feedback-loops/ . Practice consensus; I found no controlled effect size.

## Facts that matter for a small free-tier demo

### Findings
1. **Quota may be the binding limit.** Third-party readings in autumn 2026 give free Gemini Flash about 5 requests/min and 20/day, Flash-Lite 15/min and 500/day; other sources say far more. [unconfirmed; check AI Studio for this key] https://imisofts.com/blog/gemini-api-free-tier-limits/ , https://www.aifreeapi.com/en/posts/gemini-api-rate-limits-per-tier . If 20/day is right, every extra review or repair call matters a great deal.
2. Trust signals in this order: compiler/type/syntax and runtime errors, then generated-test passes, then generated-test failures, then LLM review opinions. [judgement from sections 1, 2, 4]
3. One or two repair rounds give most of the value. More rounds should need measurable progress.
4. A failing generated test is not proof the code is wrong.
5. If tests are written, write them from the spec in a separate call that has not seen the code.
6. A fresh-context review is modestly better than self-review on thin evidence, with low precision. Repeating or multi-turn review adds noise.
7. Prompting alone does not reliably stop test gaming; making tests unwritable and giving an honest "cannot satisfy" exit are the measured guards.
8. No evidence found that an LLM judge or LLM browser agent is a reliable final gate.

### Enforceable by deterministic code, no LLM call
These need somewhere to execute the generated code (browser, server sandbox or CI); static checks do not.

| Practice | Basis |
|---|---|
| Parse, compile and type check every file | evidence (s.7) |
| Lint with a small, near-zero-false-positive rule set; only errors block | evidence (Google 10% rule) |
| Imports resolve to a generated file or an allowed dependency; manifest matches imports; referenced assets exist | judgement, common failure class |
| Caps on file count, lines per file, lines per task, function complexity | Google size guidance; thresholds are weakly evidenced |
| Output schema validation; reject truncated files and placeholder text such as "TODO" or "rest unchanged" | judgement |
| Run tests with timeout; record which checks ran and fail if zero tests or zero assertions ran | judgement; harness bugs are real (s.4) |
| Test files read-only to the coder (hash compare); reject added skips or removed assertions | ImpossibleBench, partial guard |
| Flag code containing literal expected values from tests | judgement; heuristic, will false-positive |
| Hard cap on repair rounds; stop on repeated identical error; fresh start instead of a third patch | evidence (s.2) |
| Keep the best-scoring snapshot; reject a repair that increases errors or breaks a passing test | judgement from degradation evidence |
| Rerun the whole suite after every change; keep a failing case as a regression test once confirmed correct | standard practice |
| Smoke test: load page, fail on uncaught errors, unhandled rejections, failed resources, empty body; optionally click visible controls | common technique, effectiveness unmeasured |
| Definition of done as a fixed checklist of the above, with honest "passed / failed / not checked" reporting | Scrum concept |

### What still needs a model or a person
Whether the spec was understood, design quality, whether a failing test or the code is wrong, and whether the UI does what was asked.

## Confidence

- **High:** bounded repair with real execution errors helps; most gain is in the first one or two rounds; LLM tests are often wrong and follow the code they can see.
- **Medium:** separate-context test writing and review are better; self-generated-test feedback can make correct code worse; deterministic checks should gate before any LLM opinion.
- **Low:** exact review precision, cheating rates for current Gemini models, smoke-test catch rate, complexity thresholds, free-tier quota numbers.

## Gaps

No data on current Gemini models for test accuracy or test tampering; no end-to-end study of multi-file app generation with these loops; no measurement of smoke-test catch rates. The cheapest way to close these is to measure on the project's own runs.
