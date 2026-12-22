# Process rules for a programmatic multi-agent build pipeline

Extracted from a set of local agent dev-process instructions (orchestrated build teams, review loops, TDD, debugging, verification) and restated in general terms. Issue tracking, git hosting, pull requests, cloud and multi-session coordination are left out.

**Classes**
- **A**: pure code.
- **B**: code acting on a schema-validated LLM answer.
- **C**: prompt text only.

Most B rules are worth making "B with an A backstop": code checks the shape and whatever facts it can (files exist, ids resolve, exit codes), and the model supplies only the judgement.

## 0. Cross-cutting (the orchestrator itself)

| ID | Rule | Phase | Failure prevented | Class | Check sketch |
|---|---|---|---|---|---|
| X1 | Every phase emits a named, typed artifact that the next phase consumes. No phase works from memory or chat history. | all | Drift, invented requirements | A | State machine; a transition requires the schema-valid artifact |
| X2 | Each agent gets a constructed brief (its task, the interfaces it touches, global constraints), never the accumulated history. | all | Context bloat, cost, anchoring | A | Prompt built from named fields only; cap brief size |
| X3 | Keep a persistent ledger of completed tasks, rounds and decisions; resume from it, never redo completed work. | all | Re-running finished work after a restart | A | Append-only run log keyed by task id; skip `done` |
| X4 | Hard budgets per stage (agents, rounds, calls). Budgets are ceilings, not targets. | all | Infinite loops, runaway cost | A | Counters in the orchestrator |
| X5 | Set the model tier explicitly on every call; cheap for precise briefs, stronger for planning, judgement and repeated failures. | all | Silent expensive defaults, weak planning | A | Role-to-model table; no call without a model |
| X6 | When blocked by ambiguity mid-run, decide, record "decision, reason, cost if wrong", and continue. Show all decisions at the end. | build, report | Stalls, or hidden assumptions | B | `decisions[] {what, why, cost_if_wrong, alternative}` in every worker reply; aggregated into the report |
| X7 | Workers do not spawn their own helpers or reviewers. | build, review | Duplicate review seats, cost | A | Only the orchestrator can call models |
| X8 | An escalation must change something (more context, stronger model, smaller task, corrected plan). Never retry identically. | repair | Same failure repeated | A | Retry policy must mutate one of: context, model, task split |

## 1. Intake

| ID | Rule | Failure prevented | Class | Check sketch |
|---|---|---|---|---|
| I1 | Triage the request into a size/kind, and let that set depth and budgets. | Over- or under-processing | B | `{size: tiny|small|project, kind, has_ui}` selects a budget row |
| I2 | If the request is several independent systems, split it or narrow to one. | Unbuildable scope | B | `independent_subsystems[]`; if more than 1, pick the first and list the rest as non-goals |
| I3 | Ask only when the answer would change what gets built; otherwise state the assumption. | Needless questions, unstated defaults | B | `questions[] {q, what_changes}` (max 1 to 3); `assumptions[]` shown to the user |
| I4 | If the input is already a finished plan, check and translate it; do not reopen its choices. | Overriding the user's decisions | B | `input_type: idea|spec|plan`; `plan` skips design options |
| I5 | Reject bad input at the boundary (empty, too large, wrong type). | Failures deep in the run | A | Extension/MIME allow-list, UTF-8 decode, size cap |

## 2. Spec

| ID | Rule | Failure prevented | Class | Check sketch |
|---|---|---|---|---|
| S1 | The spec is grounded only in the user's input plus recorded assumptions. | Invented features | B | Every requirement has `source: quote|assumption_id`; code checks the quote is a substring of the input |
| S2 | Spec has goals, non-goals, constraints, requirements, and acceptance criteria with exact values. | Vague targets, scope creep | A | Schema with non-empty required fields |
| S3 | Consider 2 to 3 approaches, record trade-offs, pick one with a reason. If only one is sensible, say why. | First-idea architecture | B | `approaches[]` length 1 to 3, `chosen`, `reason`; length 1 requires `why_only` |
| S4 | No placeholders ("TBD", "handle edge cases", "add validation"). | Implementer guesses | A | Regex deny-list over spec and plan |
| S5 | A fresh "builder" reads the spec and lists only the questions where a wrong guess would matter. | Gaps found during build | B | `questions[] {q, why, rank}`; empty passes; one round only |
| S6 | Name up to five likely failure inputs that no requirement covers, with expected behaviour, and give each a test. Silence in the spec is not permission to crash. | Obvious edge-case breakage | B | `review_focus[] {input, expected, test_id}`; code checks each `test_id` exists in the plan |
| S7 | No new dependency without flagging it. | Bloat, unavailable or unrunnable packages | A | Parse imports and manifest; diff against the spec's `allowed_dependencies` |
| S8 | Review the spec on distinct lenses (drift from input, feasibility, scope, efficiency/UX). One lens per reviewer. | Blind spots | B | `verdict: pass|fail`, `issues[] {severity, where, expected, actual, fix}` |

## 3. Plan

| ID | Rule | Failure prevented | Class | Check sketch |
|---|---|---|---|---|
| P1 | Lock a file map first: each file, one responsibility. | Sprawl, tangled units | A+B | `files[] {path, purpose}`; code checks unique, relative, safe paths |
| P2 | A task is the smallest unit with its own test that a reviewer could reject independently. Fold setup and docs into it; batch trivial same-shape edits. | Too-fine or too-coarse tasks | B | Each task has at least one test; maximum task count |
| P3 | Each task lists files, `consumes` and `produces` with exact signatures, test names with assertions, and the verify command. | Mismatched interfaces | A | Schema required fields |
| P4 | Every requirement maps to a task and a test. | Silently dropped requirements | A | Set difference of requirement ids and `task.covers[]` must be empty |
| P5 | Names and signatures agree across tasks; every consumed symbol is produced earlier. | Integration failures | A | Symbol table check over `consumes`/`produces` |
| P6 | Global constraints are copied verbatim into every task brief and review. | Constraint loss | A | String injection into prompt template |
| P7 | Tasks sharing a file are one task or strictly ordered; only independent tasks run in parallel. | Conflicting writes | A | File-set intersection; topological sort of dependency graph, reject cycles |
| P8 | Pre-flight conflict scan: one row per task pair sharing a file or interface, one row per task checking its tests against its own description. A bare "clean" is not a scan. | Contradictions surfacing mid-build | B | Code generates the required rows; model must answer every one |
| P9 | The plan holds decisions, not the program: signatures and tests, code bodies only where not determined. | Plan longer than the code | A | Warn if code-block or plan size exceeds a ratio of the spec |

## 4. Build

| ID | Rule | Failure prevented | Class | Check sketch |
|---|---|---|---|---|
| D1 | One fresh implementer per task with only its brief. | Context pollution | A | New conversation per task |
| D2 | Implement exactly the task: nothing missing, nothing extra, no drive-by refactors. | Scope creep | A+B | Reject writes outside the task's file list; reviewer reports `missing[]`/`extra[]` |
| D3 | Write the test first and see it fail for the expected reason. | Tests that cannot fail | A (needs a runner) | Run tests with implementation absent or stubbed: require non-zero exit with assertion or not-implemented failure, not a syntax error |
| D4 | Then minimal code; see it pass. | Untested or overbuilt code | A | Exit code 0 |
| D5 | Extend or replace existing code; never add a second parallel version. | Duplicate logic | B (plus A) | Duplicate symbol and clone detection; reviewer lens |
| D6 | Workers report one of DONE, DONE_WITH_CONCERNS, NEEDS_CONTEXT, BLOCKED. | Silent low-quality output | B | Status enum; code routes each |
| D7 | Integrate one task at a time, in dependency order; after each, run the checks. | N-way conflicts, late seam bugs | A | Serialized merge into the workspace, then test run |
| D8 | An implementer's self-review never replaces independent review. | Self-grading | A | Review call is mandatory in the state machine |

## 5. Review

| ID | Rule | Failure prevented | Class | Check sketch |
|---|---|---|---|---|
| R1 | Reviewer is a fresh context that gets the brief, the constraints, the diff and test output, not the author's reasoning. | Anchored review | A | Prompt assembly |
| R2 | Two separate verdicts per task, spec compliance and code quality; both required. | "Nice code, wrong thing" | B | `spec: pass|fail|cannot_verify`, `quality: approved|needs_fixes` |
| R3 | Every finding has severity, file, line, what, why, fix. | Vague unactionable review | A+B | Schema; code checks file and line exist |
| R4 | Verify each finding against the code before acting; reviewers can be wrong. | Churn, wrong fixes | B | Require a quoted `evidence` snippet, checked as a substring; fixer may answer `disputed` with a reason |
| R5 | "Cannot verify from the diff" items are resolved by the orchestrator, not dropped. | Unchecked requirements | B | Second call with the named files attached |
| R6 | Never tell the reviewer what not to flag or how severe to rate it. | Pre-judged review | A | Template has no free-text suppression field |
| R7 | After all tasks, one whole-project review naming the seam risks: shared model drift, renamed call sites, duplicated helpers, unwired pieces. | Cross-task bugs | B | Single call with full tree and a fixed risk checklist |
| R8 | The first review must report everything at once, including siblings of each finding (same class elsewhere). | Endless new findings per round | C | Prompt wording |
| R9 | Reviewer lists what it noticed but set aside, with reason. | Silent omissions | B | `declined[] {behaviour, reason}` |
| R10 | Run a security pass (input validation, secrets, unsafe execution). | Obvious unsafe output | A+B | Secret and dangerous-call regexes; reviewer lens |

## 6. Test and verification

| ID | Rule | Failure prevented | Class | Check sketch |
|---|---|---|---|---|
| T1 | No "done" claim without fresh output from the command that proves it. | False success | A | Status is set only from the orchestrator's own run, never from model text |
| T2 | Run the whole suite from a clean state on the integrated project, plus each acceptance criterion. | Green parts, broken whole | A | Fresh sandbox: install, build, all tests, smoke run |
| T3 | Every acceptance criterion is shown by something that ran; report met or not met. | Unverified criteria | A+B | `criteria[] {id, evidence_test_id}`; code checks the test ran and passed |
| T4 | Tests assert real behaviour with hand-written expected values, not mocks, source text or the code under test. | Hollow tests | B (A heuristics) | Reject tests with no assertion, `expect(true)`, or that only assert on mocks; reviewer lens |
| T5 | A fix may change code, not weaken or delete the test. | Gaming the gate | A | Hash test files; fixer writes to them are rejected or separately justified |
| T6 | Test output is clean: warnings are findings. | Hidden problems | A | Scan output for warning patterns |
| T7 | Wait on conditions with a timeout, not fixed sleeps. | Flaky tests | A | Lint for sleep calls in tests; per-run timeout |
| T8 | If there is a UI, drive it: happy path, one error path, one boundary; capture a screenshot or preview. | UI that does not work | A | Headless load, fail on console errors, save preview |

## 7. Repair

| ID | Rule | Failure prevented | Class | Check sketch |
|---|---|---|---|---|
| F1 | Root cause before fix: reproduce, read the full error, trace the bad value to its source. | Symptom patching | B | Fixer must return `root_cause` and `evidence` before its patch |
| F2 | One hypothesis, one smallest change at a time. | Untraceable fixes | A+B | Cap patch size and files; one finding group per patch |
| F3 | Add a test that pins the bug before fixing it. | Regression | A | New test fails before the patch and passes after |
| F4 | Capped loop. Early rounds reuse the author; later rounds use a fresh, stronger fixer told what was tried. After about 3 failed fixes, question the design. | Thrashing | A | Round counter; escalation table; at cap, go to replan or adjudicate |
| F5 | Re-review is scoped: a verdict per finding (addressed or not) plus new breakage in the fix diff only. | Loop that never converges | B | `verdicts[]` must cover every finding id |
| F6 | Minor findings are logged, never enter the fix loop. | Nit-driven loops | A | Filter by severity |
| F7 | At the cap, adjudicate each open item (reviewer wrong, deferred, or load-bearing) and record a ruling; never discard silently. | Stuck run or hidden defects | B | `rulings[] {finding_id, decision, reason}` for all open ids |
| F8 | Final review gets a single fix wave with all findings in one batch. | Per-finding fixers multiplying cost | A | One fixer call |
| F9 | A repair sweeps every place the same fact appears, and verifies the new value at its source. | Stale copies found next round | A+B | Grep for the old literal or symbol after the patch |
| F10 | A repair introduces no new mechanism or design decision. | New unreviewed surface | A+B | Reject new files or dependencies in fix patches |
| F11 | A failure that also occurs on the untouched baseline is reported, not fixed inside the task. | Scope creep | A | Re-run failing test on the pre-task snapshot |
| F12 | Validate at the source and at boundaries, not just where the error surfaced. | Recurrence by another path | C | Prompt wording |

## 8. Report

| ID | Rule | Failure prevented | Class | Check sketch |
|---|---|---|---|---|
| E1 | Report is built from recorded facts: files, test results, review rounds, findings fixed and left open. | Optimistic summaries | A | Template filled from the ledger |
| E2 | List every decision made on the user's behalf with its cost if wrong. | Hidden choices | A | Dump `decisions[]` and `rulings[]` |
| E3 | Never say "none deferred" unless the deferred list is empty; anything unfinished is named. | Silent gaps | A | Derived from the open-items list |
| E4 | State what was not verified. A run that failed its gates is labelled so. | Unverified output presented as working | A | Status enum: passed, passed_with_open_items, failed |

## Prompt wording worth reusing

Paraphrased and generalised.

**Implementer**
- "The brief is your requirements. Use its exact values and signatures verbatim."
- "Implement exactly this task. Change nothing outside the listed files. Extend existing code; do not build a second version."
- "Write the failing test first, then the smallest change that makes it pass."
- "Keep going until every acceptance criterion is met. Check them one at a time; claim a criterion only if you saw it work, otherwise say what is missing."
- "If the brief leaves a fork open, take your best option and name both."
- "It is fine to stop and say this is too hard. Bad work is worse than no work. Report BLOCKED or NEEDS_CONTEXT with what you tried."
- "Before reporting, self-review for completeness, overbuilding, naming, and whether tests check behaviour."

**Reviewer**
- "Do not trust the author's report. It is a set of unverified claims; a stated rationale never lowers a severity."
- "First: missing, extra, or misunderstood against the brief. Second: is it well built."
- "Report every finding in one pass. For each, check its siblings elsewhere."
- "The spec says what the software must do, not everything it will meet. Judge silent cases by what a reasonable user would expect."
- "Not everything is critical. Important means the task cannot be trusted until fixed; polish is minor."
- "Every finding cites file and line. Do not say something looks fine without naming what you checked."
- "If it is clean, say so and stop. Do not invent findings."
- "Review only; change nothing."
- Scoped re-review: "Verdict each finding ADDRESSED or NOT ADDRESSED. 'Attempted' is not addressed. Inspect only the fix diff for new breakage."
- Spec lens: "Review through this one lens only. Be skeptical of generated output."
- Builder check: "You will build from this document and cannot ask its author. List only what you would have to guess where a wrong guess matters. Otherwise say nothing important is left."

**Fixer**
- "Find the root cause before proposing a change. State one hypothesis and the evidence."
- "Make one fix. No 'while I am here' changes. Fix the code, not the test."
- "Restate each finding technically and check it against the code. If it is wrong, say why; do not agree for politeness."
- "No new mechanisms, tables or design decisions as part of a repair."
- "Fix every place that states the same fact, in one change."
- Escalation: "A previous attempt failed N times. You own it now. Here is what was tried."

## Conflicts between source rules

| Conflict | Options found | Suggested choice for this demo |
|---|---|---|
| Ask before building (approval gates, mandatory question lists) versus continuous autonomous execution | Hard approval gate; exactly one gate; no gates | One optional checkpoint after spec and plan; default is run through and record decisions (X6) |
| Test-first as absolute versus "where a test surface exists" | Delete code written before tests; or pragmatic TDD | Test-first for logic; static, config and visual files exempt. Enforce by the red/green gate, not prose |
| Review rounds | Up to 5 per task; 1 pass plus 1 confirmation; re-check until approved; never "until clean" | Per task at most 2 fix rounds (round 2 with a stronger model), then adjudicate. Whole project: 1 review, 1 fix wave, 1 scoped re-review |
| Review per task versus one batched review | Per-task gate catches early; batching is far cheaper and faster | Code checks (compile, tests) per task; LLM review per task only for larger builds; always one whole-project review |
| Spec effort | Full research and design docs; or "the request is the spec", zero spec agents | Route by size (I1) |
| Reviewer independence versus "known and declined" lists | Never tell reviewers what to ignore; also carry declined findings forward so they do not resurface | First review gets no suppressions; re-review is scoped by finding id; dedupe declined items in code |
| Report "everything found" versus "only high confidence" | Exhaustive pass; or an 80% confidence threshold | Collect all with a confidence field; code filters what enters the fix loop |
| "Stop and escalate when unsure" versus "never stop, decide" | Worker escalates; controller rules | Workers may return BLOCKED; the orchestrator decides and records, never waits |
| Parallel implementation versus serial only | Parallel on isolated copies with serial merge; or never parallel | Parallel only for tasks with disjoint files and no dependency (P7); merge serially |
| Re-running tests | Reviewer should trust the author's test evidence; verifier should trust nobody | The orchestrator runs tests itself, so both are satisfied and reviewers never run them |
| Smaller files preferred versus do not restructure | Split aggressively; follow existing patterns | Greenfield: small single-purpose files set in the plan; no unplanned splits during build |

## Implementation notes

- D3, D4, T1, T2, T5, T7 and T8 need something that can execute generated code. Without a sandbox they cannot be enforced, and the report must say "not executed" (E4). Choose the execution environment before designing the pipeline.
- Highest value for least effort: X1, X4, P4, P5, P7, T1, T5, R3, F4, F6, E1.
- A minimal loop: intake, spec (+ builder check), plan (+ coverage and symbol checks), per task (test red, implement, test green, optional review, at most 2 fixes), integrate, clean run, whole-project review, one fix wave, scoped re-review, report from the ledger.
