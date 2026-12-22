# Open-source coding agents and edit formats

Research lane 03 for softserve. Compiled 2026-12-22.

How to read the confidence tags:
- **[primary]** read from the paper, repo source or official doc. Many pages were read through a summarising fetch tool, so spot-check a number before quoting it publicly.
- **[secondary]** from a search summary, blog or press coverage.
- **[unconfirmed]** recalled or inferred, not verified in this pass.

## Short answers

1. **Formats.** For new files, whole-file output in a fenced block is the simplest and most reliable. For repairs, search/replace beats unified diff on almost every measurement, including Gemini 2.5 Flash. Whole-file rewrite stays competitive for short files and weak models. Putting code inside JSON lowers code quality.
2. **Pipeline or loop.** Fixed pipelines were cheaper and competitive on issue fixing in 2024. Newer evidence favours small, simple loops with strong models and shows that extra harness or multi-agent machinery mostly adds cost. No controlled study was found comparing a fixed pipeline with a free loop on greenfield generation.

---

## Part A: the agents

### SWE-agent
- **Loop:** free agent loop (one thought and one command per turn) over a custom "agent-computer interface": windowed file viewer, search commands, line-range edit command with a linter. [primary] https://arxiv.org/html/2405.15793v3
- **Context:** only the last 5 observations are kept in full. [primary] same
- **Stop:** the model calls `submit`, or a per-task cost budget ($4) is exceeded and the current edits are submitted automatically. [primary] same
- **Failure feedback:** malformed output is re-requested with an error; edits that fail lint are rejected and the model sees the error, the would-be result and the original. [primary] same
- **Ablations** (SWE-bench Lite, GPT-4 Turbo, full = 18.0%): [primary] same

| Change | Resolve rate |
|---|---|
| No edit command | 10.3% |
| Edit without linting | 15.0% |
| No search tool | 15.7% |
| Iterative (paged) search | 12.0% |
| Viewer window 30 lines | 14.3% |
| Full file instead of window | 12.7% |
| Full history instead of last 5 | 15.0% |
| No demonstration | 16.3% |

These are 2024-model numbers. The direction (guardrails on edits, trimmed context) is more durable than the sizes.

### mini-SWE-agent
- **Loop:** about 100 lines of Python; bash is the only tool; linear append-only history; each command is a fresh `subprocess.run`; no tool-calling API needed. [primary] https://github.com/SWE-agent/mini-swe-agent
- **Stop:** step, cost and wall-clock limits, plus exit after 3 consecutive format errors. Default cost limit $3; the step limit defaults to off. It now compacts context by default. [primary] https://raw.githubusercontent.com/SWE-agent/mini-swe-agent/main/src/minisweagent/agents/default.py
- **Result:** the README claims over 74% on SWE-bench Verified. That is the project's own claim and depends on the model. [primary source, self-reported]

### OpenHands
- **Loop:** event-driven free loop; states RUNNING, PAUSED, FINISHED, ERROR, waiting for confirmation. [primary] https://arxiv.org/html/2511.03690v1
- **Context:** an LLM summarising condenser; up to 2x lower API cost with no loss (54% with vs 53% without on a SWE-bench Verified subset). [primary, vendor] https://openhands.dev/blog/openhands-context-condensensation-for-more-efficient-ai-agents
- **Stuck detector (deterministic):** same action and result 4+ times; same action erroring 3+ times; 3+ consecutive agent messages without progress; A/B ping-pong 6+ cycles; repeated context-window errors. [primary] https://docs.openhands.dev/sdk/guides/agent-stuck-detector
- **Edit format:** a string-replace editor tool. [unconfirmed in this pass]
- **Results:** 72.8% SWE-bench Verified with Claude Sonnet 4.5, 65.2% with Qwen3 Coder 480B. [primary, vendor] https://arxiv.org/html/2511.03690v1

### Aider
- **Control:** human-driven chat, not an autonomous loop. Each turn is one model call, plus limited automatic retries on edit, lint or test failures. [unconfirmed for retry details] Lint/test feature: https://aider.chat/docs/more/edit-formats.html and the docs site.
- **Context:** repo map of important symbols and signatures, ranked over a file dependency graph, default budget 1k tokens. [primary] https://aider.chat/docs/repomap.html
- **Edit formats:** `whole` (full file), `diff` (search/replace blocks), `diff-fenced` (path inside the fence; used for Gemini), `udiff` (for GPT-4 Turbo "laziness"), `editor-diff`, `editor-whole`. [primary] https://aider.chat/docs/more/edit-formats.html
- **Gemini settings in source:** `diff-fenced` for Gemini 2.5 Pro, 2.5 Flash, 2.5 Flash-Lite and 3 Pro preview. [primary] https://raw.githubusercontent.com/Aider-AI/aider/main/aider/resources/model-settings.yml
- **Architect/editor split** (133 Python Exercism tasks): [primary] https://aider.chat/2024/09/26/architect.html

| Architect | Editor (format) | Pass | Solo baseline |
|---|---|---|---|
| o1-preview | o1-mini or DeepSeek (whole) | 85.0% | 79.7% |
| o1-preview | Claude 3.5 Sonnet (diff) | 82.7% | 79.7% |
| Claude 3.5 Sonnet | itself (diff) | 80.5% | 77.4% |
| GPT-4o | itself (diff) | 75.2% | 71.4% |

  Gains are about 3 to 5 points and cost a second model call per task. All models are from 2024.

### Agentless (fixed pipeline, no tool use by the model)
Source: https://arxiv.org/html/2407.01489v2 [primary]
- **Pipeline:** hierarchical localisation (top 3 files by LLM ranking plus embeddings, then class/function skeletons, then edit locations); repair by sampling 40 search/replace patches in ±10-line windows; validation by AST-based normalisation and filtering, existing regression tests, one generated reproduction test, then majority vote.
- **Stop:** structural. The pipeline ends after selection.
- **Results:** 32.0% on SWE-bench Lite at $0.70 per issue, above the open agents of the time and cheaper than SWE-agent ($1.62 to $2.53).
- **Ablations:**

| Step | Result |
|---|---|
| Selection by majority vote only | 25.7% |
| + regression tests | 27.0% |
| + reproduction test | 32.0% |
| 1 greedy patch per location | 80 fixed, against 96 with 40 samples |
| Some sample correct (upper bound) | 42.0%, so selection loses about 10 points |
| Skeleton vs full file for element localisation | 58.3% vs 53.7% contain the right location, 7x cheaper |

- Of 300 issues, 213 produced a test that reproduced the bug, and only 94 of those also reported "resolved" on the true fix. Generated tests are noisy oracles.
- Issue repair in an existing repository is not greenfield generation.

### AutoCodeRover
- Two stages: LLM-driven AST-aware code search (plus spectrum-based fault localisation when tests exist), then patch writing. 19% on SWE-bench Lite at about $0.43 per issue. [primary] https://arxiv.org/abs/2404.05427

### Moatless
- Constrained action set (FindClass, FindFunction, ViewCode, StringReplace, CreateFile, RunTests, Finish, Reject) driven by tree search with value function, discriminator and feedback generator; limits on iterations, expansions and depth. [primary] https://github.com/aorwall/moatless-tree-search
- The original Moatless is listed at $0.14 to $0.17 per issue in the Agentless comparison. [primary] https://arxiv.org/html/2407.01489v2

### Cline and Roo Code
- Interactive free loops in the IDE with human approval. [unconfirmed in detail]
- **Edit tools:** whole-file write plus search/replace (`replace_in_file` in Cline, `apply_diff` in Roo). [primary] https://cline.ghost.io/improving-diff-edits-by-10/ and https://docs.roocode.com/features/tools/apply-diff
- **Cline's measured diff-edit work:** an order-independent multi-block apply algorithm, model-specific delimiters (`---/+++` for Anthropic; `>>>/<<<` style works better for Gemini and xAI) and per-model prompts raised diff-edit success by over 10% on average. [primary, vendor] https://cline.ghost.io/improving-diff-edits-by-10/ . Gemini 2.5 Pro gained about 10.2% (relative). [secondary] https://x.com/cline/status/1937309635507343616
- **Claude 4 figures:** hard-case diff-edit success 64.4% to 84.3%; production failure 10% to 6%. [secondary] https://cline.ghost.io/cline-v3-18-gemini-cli-provider-optimized-claude-4/
- **Roo matching:** exact by default; optional Levenshtein fuzzy matching searching outward from a line hint; per-file consecutive error counter. [primary docs] https://docs.roocode.com/features/tools/apply-diff ; global consecutive-mistake limit of 3 [secondary] https://deepwiki.com/RooCodeInc/Roo-Code/5.5-error-handling-and-retries

### Gemini CLI
- **Loop:** free agent loop, hard cap of 100 turns. [primary] https://raw.githubusercontent.com/google-gemini/gemini-cli/main/packages/core/src/core/client.ts
- **Loop detection:** same tool-call cycle (length 1 to 5) repeated 5 times; a 50-character chunk streamed 10 times close together; after 30 turns an LLM judge checks periodically (0.9 confidence, second model confirms). [primary] https://raw.githubusercontent.com/google-gemini/gemini-cli/main/packages/core/src/services/loopDetectionService.ts
- **Context:** compression triggers at 0.5 of the token limit, keeps the newest 30%, and budgets 50k tokens for tool responses. [primary, constants only] https://raw.githubusercontent.com/google-gemini/gemini-cli/main/packages/core/src/context/chatCompressionService.ts (path may be `services/`)
- **Edit tool:** `old_string`/`new_string`, tried as exact, then whitespace-insensitive lines, then token regex, then Levenshtein fuzzy (not under 10 characters); then an LLM "fix my search string" call; rejects `new_string` containing omission placeholders such as "rest of methods ..."; keeps line endings and indentation. [primary] https://raw.githubusercontent.com/google-gemini/gemini-cli/main/packages/core/src/tools/edit.ts
- **Field reports:** "could not find the string to replace" is a common complaint, reported as worse on 2.5 Flash. [secondary, anecdotal] https://github.com/google-gemini/gemini-cli/issues/5054 , https://github.com/google-gemini/gemini-cli/issues/3109
- One PR reports the replace failure rate falling from 7.3% to 5.4% with tooling and prompt changes. [secondary] https://github.com/google-gemini/gemini-cli/pull/19240

---

## Part B (question 1): which output and edit formats are reliable

### Aider code-editing benchmark, same model, different format
[primary] https://aider.chat/docs/leaderboards/edit.html (percent correct / percent well formatted)

| Model | whole | diff |
|---|---|---|
| gemini-exp-1206 | 80.5 / 100 | 69.2 / 84.2 |
| o1-mini | 70.7 / 90.0 | 61.1 / 100 |
| Llama 3.1 405B | 66.2 / 100 | 63.9 / 92.5 |

- Flash-class and small models were mostly run with `whole` and hit 97 to 100% format compliance. Gemini experimental models in `diff` were at 83.5 to 85.7%; Gemini 1.5 Pro in `diff-fenced` at 87.2 to 96.2%.
- Format compliance is not correctness: Qwen2.5-Coder 0.5B is 100% well formatted and 14.3% correct; 7B is 57.9%; 32B is 72.9%.

### Aider polyglot (harder, multi-language)
[primary] https://aider.chat/docs/leaderboards/

| Model | Format | Correct | Well formatted | Malformed responses |
|---|---|---|---|---|
| Gemini 2.5 Pro 06-05 (default think) | diff-fenced | 79.1% | 100% | 0 |
| Gemini 2.5 Pro 03-25 | diff-fenced | 72.9% | 92.4% | 21 |
| 2.5 Flash 05-20 (24k think) | diff | 55.1% | 95.6% | 15 |
| 2.5 Flash 04-17 | diff | 47.1% | 85.3% | 55 |
| 2.5 Flash 05-20 (no think) | diff | 44.0% | 93.8% | 16 |

No Gemini 3.x rows were on the page. Google's model card is reported to give 2.5 Flash 51.1% whole vs 44.2% diff. [secondary, unconfirmed] https://storage.googleapis.com/deepmind-media/Model-Cards/Gemini-2-5-Flash-Model-Card.pdf

### Diff-XYZ (JetBrains, 1,000 real commits, exact match)
[primary] https://arxiv.org/html/2510.12487v2

| Model | Generate: search/replace | Generate: udiff | Apply: S/R vs udiff | Reverse-apply: S/R vs udiff |
|---|---|---|---|---|
| Gemini 2.5 Flash | **0.88** | 0.72 | 0.95 vs 0.90 | 0.85 vs 0.34 |
| GPT-4.1 | 0.95 | 0.81 | 0.96 vs 0.90 | 0.93 vs 0.88 |
| Claude 4 Sonnet | 0.94 | 0.82 | 0.97 vs 0.95 | 0.87 vs 0.82 |
| Qwen2.5-Coder 32B | 0.68 | 0.23 | 0.92 vs 0.84 | 0.85 vs 0.87 |
| Qwen2.5-Coder 7B | 0.28 | 0.06 | 0.75 vs 0.58 | 0.71 vs 0.65 |
| Qwen2.5-Coder 3B | 0.14 | 0.01 | 0.41 vs 0.38 | 0.29 vs 0.17 |

- Dropping line numbers from hunk headers (udiff-l) is very bad for generation (Gemini 0.36).
- Caveat: the task is to express a known change as a diff, not to fix code from an instruction, and whole-file output is not one of the arms.

### Other format studies
- Internal Llama-based repair model: solve rate with high-level instructions was 16% unified diff, 16% line diff, 43% search/replace (detailed instructions 23/22/51%). The model was fine-tuned on search/replace, so this is biased. [primary] https://arxiv.org/pdf/2507.18755
- Qwen2.5-Coder 0.5B and a 100M model, Flutter: whole-file generation beat iterative search/replace on compile rate and judge scores; diffs were competitive only for short local edits. These are trained tiny models. [primary abstract] https://arxiv.org/pdf/2609.05779
- Full rewrite was the cheaper option for about half of function-level samples; structure-aware block/function replacement cut latency and cost by over 30% on long files at equal accuracy. [primary abstract / secondary] https://arxiv.org/abs/2604.27296
- Cascaded-editing paper: whole-file and search/replace performed about the same; unified diff used more tokens than whole-file. [secondary] https://arxiv.org/pdf/2604.19201
- Unified diff reduced GPT-4 Turbo "lazy" elisions (laziness benchmark 20% to 61%); turning off flexible patch application increased editing errors 9x. This is the evidence **for** udiff, and it is specific to 2023 GPT-4. [primary] https://aider.chat/2023/12/21/unified-diffs.html

### JSON or tool-call wrapping versus fenced text
- Aider, whole files, 5 runs: every model did worse returning code through a JSON `write_file` call than in a Markdown fence, with more SyntaxError and IndentationError; strict schema mode did not help. Models: Claude 3.5 Sonnet, DeepSeek Coder V2, two GPT-4o snapshots (the smallest gap was 0.4 points). Per-model figures are only in charts. No Gemini model was tested, and it dates from August 2024. [primary] https://aider.chat/2024/08/14/code-in-json.html
- Format restrictions, including JSON mode, can hurt reasoning; reasoning in free text then converting preserves it. [secondary summary of the paper] https://arxiv.org/pdf/2408.02442 . A 2026 paper argues the harm comes from forcing schema tokens before reasoning finishes. [secondary] https://arxiv.org/html/2606.09410
- Gemini forum reports: double-escaped strings, stray `\n`, unterminated strings and repetition on long structured outputs, code fences leaking into JSON. Anecdotal, mixed dates, some unreproduced. [secondary] https://discuss.ai.google.dev/t/function-call-string-property-is-double-escaped/37867 , https://discuss.ai.google.dev/t/unterminated-string-for-long-outputs/98316 , https://discuss.ai.google.dev/t/n-issue-when-calling-in-structured-output-mode/68008
- Gemini has since improved schema support (November 2025); that does not measure code quality inside JSON. [secondary] https://blog.google/technology/developers/gemini-api-structured-outputs/

**Not found:** any measurement of whole vs search/replace vs JSON on Gemini 3.x models.

---

## Part C (question 2): fixed pipeline versus autonomous loop

### For fixed structure
- Agentless beat the open agents of 2024 at lower cost (above). https://arxiv.org/html/2407.01489v2
- A non-coding study (nanophotonic design) found a fixed workflow with Gemini 2.5 Flash/Pro had higher success and more successes per token than autonomous setups; autonomy helped more with stronger models. Weak controls. [secondary] https://arxiv.org/pdf/2608.28877
- Deterministic guardrails inside loops have measured or shipped value: lint-gated edits (+3 points, SWE-agent), trimmed history (+3 points), stuck detectors and turn caps (OpenHands, Gemini CLI).
- Extra agent machinery tends to add cost without success:
  - Eight models, three production harnesses: little effect on success, large effect on cost (Claude Code 2.1x Pi on Terminal-Bench 4.0); enabling subagents in Codex cost 3.0x with no gain. [primary abstract] https://arxiv.org/pdf/2612.05657
  - "What does a harness buy?": up to 3x cost difference with statistically similar pass rates. [secondary] https://the-decoder.com/fancy-harnesses-make-coding-agents-more-expensive-but-not-better-study-finds/
  - Planner/executor/critic vs one agent at equal budget: no significant gain, about 1.8x calls; not a coding task. [primary] https://arxiv.org/html/2609.04217
  - Thirteen business procedures: coordinated designs used 1.4 to 4.7x tokens, usually small gains, though one redesigned multi-agent arm did win (75.6% vs 67.4%). [secondary] https://arxiv.org/abs/2611.12953
  - Multi-agent failures cluster into system design, inter-agent misalignment and task verification (14 modes, 1,600+ traces). [primary abstract] https://arxiv.org/abs/2503.13657

### For free loops
- The strongest greenfield benchmarks use a simple single-agent loop with execution access. E2E-SWE (186 spec-to-repository tasks) uses a ReAct agent like mini-SWE-agent; pass@1 ranges from 11.7% to 67.7% over 13 frontier models. It did not run a pipeline arm. [primary] https://arxiv.org/pdf/2609.38335
- On issue fixing, today's high scores (65 to 75% on SWE-bench Verified) come from tool loops. Much of the change since Agentless's 32% is the model, and the benchmarks differ (Lite vs Verified), so this is not a controlled comparison. https://arxiv.org/html/2511.03690v1
- A fixed pipeline cannot react to an error type its stages did not anticipate. [reasoning, not measured]

### What greenfield failures look like
- Zero2Repo (43 spec-to-repository tasks, hidden tests, frontier models): best pass@1 35.7%. In three quarters of failing runs the dominant cause was a rule **stated explicitly in the spec**; the agent's own tests checked its own reading, passed, and it submitted. The authors recommend deriving checks from each spec clause, including refusals. [primary] https://arxiv.org/pdf/2609.38269

### How repair feedback behaves
- With **real tests** and error tracebacks (HumanEval/MBPP, up to 4 repair rounds): Gemini 2.5 Flash went 86.6 to 96.3% and 63.8 to 93.8%. Two rounds captured 76 to 95% of the total gain. Name errors were repaired about 77% of the time, assertion (logic) errors about 45%. Function-sized problems, not projects. [primary] https://arxiv.org/pdf/2604.10508
- With **model-written tests**, self-debugging often made results worse on easy tasks: Claude 3.5 Sonnet HumanEval 94.5 to 87.2%, Llama 3 70B 79.9 to 74.4%, Qwen2.5-Coder 7B 86.0 to 82.9%. With oracle tests the same method gained. [primary] https://arxiv.org/pdf/2501.12793
- Once repair calls are counted as budget, self-repair gains are often modest; fresh samples can match it; feedback from a stronger source helps more. 2023 models. [secondary summary] https://arxiv.org/abs/2306.09896
- Older positive result: execution-feedback self-debugging gained up to 12% where unit tests existed. [primary abstract] https://arxiv.org/abs/2304.05128

---

## Evidence gaps
- No Gemini 3.x edit-format or JSON-wrapping measurements.
- No controlled pipeline-versus-loop study on greenfield generation.
- Most format data is editing Python or applying diffs; little on creating several new files at once.
- Current Gemini free-tier rate limits were not checked here (the official page redirects to AI Studio).

---

## Facts that matter for a small free-tier demo

1. Greenfield generation mostly creates new files, where no edit format is needed. Whole-file fenced text had near-100% format compliance for Flash-class and small models in Aider's benchmark.
2. For repairs, search/replace is well ahead of unified diff for Gemini 2.5 Flash (0.88 vs 0.72 generation exact match). Whole-file rewrite is competitive for short files and avoids match failures; its cost is output tokens.
3. Search/replace in practice needs a forgiving applier (exact, whitespace-insensitive, then stricter-limit fuzzy, unique match only), clear errors back to the model, and an omission-placeholder check. These are all plain code (Gemini CLI, Cline, Roo).
4. Code inside JSON has measured worse than code in fences, though not on current Gemini. JSON remains reasonable for small metadata such as plans and file lists, with reasoning not squeezed behind the schema.
5. Cheap deterministic gates have evidence behind them: syntax/lint check before accepting a file, run real commands, cap turns and calls, detect repeated actions or errors.
6. Execution errors (imports, names, syntax) are what repair fixes well. Two rounds give most of the gain. Logic errors are much harder.
7. Model-written tests are weak judges: they can pass wrong code and can push a repair loop to break correct code. Checks traced to spec clauses address the most common greenfield failure.
8. Extra roles and subagents mostly multiplied calls without clear success gains. An architect/editor split gave about 3 to 5 points on 2024 models at double the calls.
9. Pipeline results come from older models and issue fixing. Treat "pipelines beat agents" as unproven for this use; the better supported claim is that a fixed pipeline makes the call count predictable and that simple harnesses are not worse than elaborate ones.
10. On a single key, sampling many candidates (Agentless's 40 patches) spends quota quickly; one greedy sample gave 80 fixes against 96.
