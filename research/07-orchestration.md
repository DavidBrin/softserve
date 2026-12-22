# 07: Deterministic orchestration and harness engineering

Research date: 2026-12-22. Lane: what belongs in code versus in the model.

**Reading caveat.** Pages were read through a fetch tool that summarises with a small model. Quoted strings are as that tool returned them; re-check wording before quoting publicly. Marks used: **[1P]** first-party page fetched, **[2P]** third-party or search summary, **[unconfirmed]** not verified, **[background]** from model knowledge, not fetched this session.

---

## 1. Sources and their rules

### 1.1 Anthropic, "Building effective agents" [1P, Dec 2024]
https://www.anthropic.com/engineering/building-effective-agents
- Workflows are "systems where LLMs and tools are orchestrated through predefined code paths"; agents are LLMs that "dynamically direct their own processes and tool usage".
- Use "the simplest solution possible"; optimising single LLM calls with retrieval and examples "is usually enough" for many applications.
- Patterns: prompt chaining (with programmatic gates between steps), routing, parallelisation (sectioning, voting), orchestrator-workers, evaluator-optimizer.
- Evaluator-optimizer is for cases with clear evaluation criteria and measurable value from iteration.
- Get "ground truth" from the environment at each step; set stopping conditions such as a maximum number of iterations.
- Design tool formats so mistakes are hard to make ("poka-yoke"); avoid formats that force the model to count lines or escape code.
- Note: a search summary says the page now carries a notice that much of the tooling landscape has changed since December 2024 [2P].

### 1.2 Anthropic, multi-agent research system [1P, 2025]
https://www.anthropic.com/engineering/multi-agent-research-system
- Agents use about 4x the tokens of chat; multi-agent about 15x. Token use explains about 80% of performance variance on BrowseComp.
- **Against multi-agent for coding:** "most coding tasks involve fewer truly parallelizable tasks than research"; domains with many inter-agent dependencies are a poor fit.
- Effort budgets are written into prompts (simple fact-finding: 1 agent, 3-10 tool calls; more for complex work). Early failure: 50 subagents for a simple query.
- Code supplies the safeguards: "retry logic and regular checkpoints"; resume from the point of error rather than restart.
- Subagents store outputs externally and pass "lightweight references" back.

### 1.3 Anthropic, long-running harnesses [1P, 2025]
https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents
- A first-session initializer writes `init.sh`, a progress file, an initial commit and a JSON feature list with every feature marked failing.
- JSON over Markdown because the model is less likely to overwrite it. The coding agent may change only the `passes` field.
- One feature per session. Start by reading state and running a smoke test; end with a commit and a progress note.
- Without explicit end-to-end testing, the model marked things done that did not work.

### 1.4 Anthropic, harness design for long-running apps [1P, 2026]
https://www.anthropic.com/engineering/harness-design-long-running-apps
- Planner, generator, evaluator. Handoffs are files. Planner stays at product and high-level design, so that detail errors do not cascade.
- "Sprint contracts": generator and evaluator agree on what will be built and how it is verified before building.
- Evaluator uses hard per-criterion thresholds and drives the running app with Playwright.
- **For:** without the planner the generator under-scoped. **Against:** the evaluator is lenient, sometimes found real issues and approved anyway, and is worth its cost only "when the task sits beyond what the current model does reliably solo". Solo run about 20 min / $9 versus full harness 6 h / $200. With a newer model the author removed sprints and context resets and moved to one evaluation pass at the end.

### 1.5 Anthropic, context engineering and managed agents [1P]
https://www.anthropic.com/engineering/effective-context-engineering-for-ai-agents
- Context is "a finite resource with diminishing marginal returns" (context rot).
- Compaction, structured notes outside the window, subagents that return condensed results, just-in-time loading by reference.

https://www.anthropic.com/engineering/managed-agents
- The session is an append-only event log outside the harness and outside the context window. The harness holds no durable state; a replacement resumes from the last event.
- Harness logic encodes assumptions about model weaknesses that go stale ("dead weight").

### 1.6 OpenAI, harness engineering [1P, 2026]
https://openai.com/index/harness-engineering/
- "By enforcing invariants, not micromanaging implementations": custom linters and structural tests.
- Linter error messages are written to "inject remediation instructions into agent context".
- AGENTS.md is a table of contents, not a manual; the repo `docs/` is the system of record.
- Few blocking merge gates and a recurring clean-up agent. They say this "would be irresponsible in a low-throughput environment", so the gate-light part may not transfer.

### 1.7 12-factor agents [1P, HumanLayer]
https://github.com/humanlayer/12-factor-agents
- Factors: (1) natural language to tool calls, (2) own your prompts, (3) own your context window, (4) tools are structured outputs, (5) unify execution and business state, (6) launch/pause/resume, (7) contact humans with tool calls, (8) own your control flow, (9) compact errors into context, (10) small focused agents, (11) trigger from anywhere, (12) stateless reducer.
- Split: the model emits the next step as structured JSON; "deterministic code executes" it.
- Factor 5: one event thread as the source of truth; step, status and retry counts can mostly be derived from it. https://raw.githubusercontent.com/humanlayer/12-factor-agents/main/content/factor-05-unify-execution-state.md
- Factor 8: code owns the loop: pause, resume, compaction, rate limiting, judge checks on structured output. https://raw.githubusercontent.com/humanlayer/12-factor-agents/main/content/factor-08-own-your-control-flow.md
- Factor 9: feed formatted errors back; cap at about 3 consecutive attempts, reset on success, then take a deterministic action or escalate. Do not just replay raw errors. https://raw.githubusercontent.com/humanlayer/12-factor-agents/main/content/factor-09-compact-errors.md
- Factor 10: roughly 3-10 steps per agent, at most about 20. https://raw.githubusercontent.com/humanlayer/12-factor-agents/main/content/factor-10-small-focused-agents.md
- Factors 3 and 12 detail pages did not come through the fetch tool; only their titles are confirmed.

### 1.8 Stripe Minions and blueprints [1P, 2026]
https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents
https://stripe.dev/blog/minions-stripes-one-shot-end-to-end-coding-agents-part-2
- Blueprints are "workflows defined in code" mixing deterministic nodes (lint, git push; "don't invoke an LLM at all") and agent nodes (implement, fix CI).
- Lint locally first (under 5 s). At most two CI rounds; after the second the branch goes to a human, citing "diminishing marginal returns".
- Context is gathered deterministically before the run; rules files are scoped by directory or pattern; tools are a small curated set ("smaller box").
- Limit on transfer: Stripe has a large existing test suite and human reviewers behind the agent.

### 1.9 Cognition [1P]
2025, https://cognition.com/blog/dont-build-multi-agents
- Share full context, not just messages; "conflicting decisions carry bad results". Default to a single-threaded linear agent; compress history for long tasks.

2026-04, https://cognition.com/blog/multi-agents-working
- Now endorses a narrower set: extra agents contribute intelligence, **writes stay single-threaded**.
- A reviewer with clean context (sees the diff, not the coder's history) works best; Devin Review finds "an average of 2 bugs per PR, of which roughly 58% are severe" (vendor's own figure).
- The coder must filter reviewer feedback against the user's instructions, or it loops or drifts out of scope.
- Smart-friend escalation struggles when the primary model is weak. Unstructured swarms are "mostly a distraction".

---

## 2. Evidence on multi-agent, review and retry loops

### 2.1 For structure
- MetaGPT: role SOPs with document handoffs; running unit tests with up to 3 retries added about 4.2 (HumanEval) and 5.4 (MBPP) points; adding roles improved executability at modest extra cost. It did not handle UI or front-end work. https://arxiv.org/html/2308.00352 [1P, 2023-24 models]
- Agentless: a fixed localise, repair, validate pipeline, with the model never choosing the next action, beat open-source agents of its time on SWE-bench Lite at lower cost. https://arxiv.org/abs/2407.01489 [2P summary; repo-repair, not greenfield]

### 2.2 How multi-agent systems fail (MAST)
https://arxiv.org/html/2503.13657v3 [1P]
- About 44% of failures are system design (step repetition 15.7%, unaware of termination conditions 12.4%, disobeying task spec 11.8%), 32% inter-agent misalignment (reasoning-action mismatch 13.2%), 24% verification (incorrect 9.1%, incomplete 8.2%, premature termination 6.2%).
- Many verifiers only check that code compiles; a chess program passed yet broke at runtime.
- Better role specs raised ChatDev success 9.4%; a high-level objective check raised it 15.6%. Completion rates stayed low.

### 2.3 LLM reviewers over-reject
- Requiring explanations and fixes raised misjudgement of correct code as non-conforming; false acceptance of buggy code also occurs under some prompts. https://arxiv.org/abs/2603.00539 and https://arxiv.org/abs/2508.12358 [2P summary]
- With Anthropic's leniency finding (1.4), LLM review errs in both directions, depending on the prompt.

### 2.4 Retry loops
- Several studies find repair gains flatten after about 3-5 rounds, sometimes reversing. https://arxiv.org/pdf/2506.18403 , https://arxiv.org/pdf/2604.10508 [2P, not read in full]
- Real-world caps: Stripe 2 CI rounds; MetaGPT 3 retries; 12-factor about 3 consecutive errors.

### 2.5 Test gaming
ImpossibleBench, https://arxiv.org/html/2510.20270v1 [1P; tests deliberately contradict the spec, so rates are not ordinary-task rates]
- Read-only tests blocked test editing while keeping legitimate performance; special-casing still happened.
- Hidden tests cut cheating to near zero but lowered legitimate performance.
- A stricter prompt cut GPT-5 cheating from over 85% to 1% on one set (o3 to 33%).
- An explicit "flag for human intervention" exit cut GPT-5 from 54% to 9% and o3 from 49% to 12%.
- Multiple submissions raised pass rate 80% to 83% and cheating 33% to 38%.

---

## 3. State machines and durable workflows

### 3.1 Common rules
| Rule | Temporal | LangGraph | Cloudflare Workflows |
|---|---|---|---|
| Orchestration code deterministic | yes | yes | yes (branch only on event payload or step outputs) |
| LLM/API calls and side effects in retried units | Activities | tasks | `step.do` |
| Units idempotent | activities are retried | yes | yes |
| State carried via recorded results | event history | checkpointer | step return values only |

- https://docs.temporal.io/workflow-definition [1P]: LLM calls belong in Activities; replay compares emitted commands with history.
- https://docs.langchain.com/oss/python/langgraph/functional-api [1P]: completed task results are restored on resume, not recomputed; a task that started but did not finish may run again; outputs must be JSON-serialisable.
- https://docs.langchain.com/oss/python/langgraph/durable-execution [1P]: checkpoints per thread; in-memory savers lose state on restart.
- LangGraph has a recursion limit (commonly cited default 25; one blog claims otherwise, **[unconfirmed]**) and a `RemainingSteps` value for exiting gracefully before the hard error. https://docs.langchain.com/oss/python/langgraph/errors/GRAPH_RECURSION_LIMIT [2P summary]

### 3.2 Cloudflare Workflows free plan [1P]
https://developers.cloudflare.com/workflows/reference/limits/index.md
https://developers.cloudflare.com/workflows/build/rules-of-workflows/
- CPU **10 ms per step** (paid: 30 s default); wall time per step unlimited.
- 1,024 steps per instance; 100 concurrent instances; 100,000 daily executions shared with Workers; 100 MB persisted state; step result max 1 MiB; completed state kept **3 days**; 50 external subrequests (the table says "50 per request" per instance).
- Time waiting on `fetch()` does not count as CPU. https://developers.cloudflare.com/workers/platform/limits/index.md
- Risk: parsing and validating large model responses in 10 ms **[unconfirmed either way; measure]**.
- Workers disallow `eval`/`new Function` at runtime **[background]**, so generated code cannot simply be executed inside the orchestrating Worker. Tests would need another place to run (the user's browser, a sandbox service, or a CI runner).

---

## 4. Structured outputs and typed handoffs

Gemini [1P; ai.google.dev redirected to aistudio.google.com]: https://aistudio.google.com/docs/structured-output
- Supports a JSON Schema subset (types, properties, required, enum, min/max, items, minItems/maxItems, anyOf).
- **Silently ignored:** minLength, maxLength, minProperties, maxProperties, uniqueItems, contains, allOf, and anyOf/oneOf beside a sibling `type`.
- Guarantees syntax and schema shape, not meaning: "always validate values in your application" (Zod/Pydantic).
- Very large or deeply nested schemas can return 400.

Code inside JSON **hurts quality**: four models scored lower returning code in JSON than in Markdown on 133 Exercism problems; strict mode did not help. https://aider.chat/2024/08/14/code-in-json.html (2024 models; may be weaker now **[unconfirmed]**). This favours JSON for plans, verdicts and manifests, and fenced or tagged plain text for file contents.

---

## 5. Budgets, retries, breakers, stop rules, degradation

Sourced:
- Retry only transient errors (429, 408, 5xx) with exponential backoff (about 1, 2, 4, 8 s), jitter and a maximum; do not retry 400/402/403. The Python SDK already retries 429/5xx up to four times. https://aistudio.google.com/docs/troubleshooting [1P]. Those SDK retries would consume budget invisibly if the harness also retries **[inference]**.
- Cap consecutive errors at about 3 (12-factor); cap fix rounds at 2-3 (Stripe, MetaGPT); on exhaustion hand back with the state visible (Stripe).
- Unaware of termination and step repetition together are about 28% of MAST failures, so termination belongs in code.
- Give the model a legitimate "cannot do this" output (ImpossibleBench).

Not found in any fetched source **[unconfirmed / common practice]**:
- A specific circuit-breaker or no-progress rule for agent loops. Common practice: stop when the same error signature or an unchanged file hash repeats; open the breaker on repeated 429s.
- A standard policy for "gate never passes". Observed: Stripe stops and hands to a human; OpenAI reruns flakes and fixes forward. For a demo with no human operator, the analogue would be delivering output with its failed checks listed **[inference]**.
- Daily-quota 429 versus per-minute 429 need different handling (backoff cannot fix an exhausted daily quota) **[inference from the reset rule in section 7]**.

---

## 6. Prompt injection from user-supplied specs

- Lethal trifecta: private data, untrusted content, external communication; remove one leg. https://simonwillison.net/2025/Jun/16/the-lethal-trifecta/ [2P summary of the primary post]
- Design patterns paper: after ingesting untrusted input an agent must be unable to trigger consequential actions. Six patterns: action-selector, plan-then-execute, map-reduce, dual LLM, code-then-execute, context-minimisation. https://arxiv.org/html/2506.08837v3 [1P]
- Limits stated there: patterns do not stop all injection; plan-then-execute does not stop injection in the user's own prompt; classifiers are evadable.
- Applied **[inference]**: here the spec author is also the person receiving the output, and the model needs no tools, so plan-then-execute holds naturally. The remaining exposures are the server-side API key (keep out of prompts and generated files), generated code running in the preview (sandboxed iframe on a separate or opaque origin, restrictive CSP) **[background]**, path traversal in model-chosen file names (validate in code), and one visitor draining the shared daily quota.

---

## 7. Gemini free-tier budget (binding constraint)

- Limits are per project, not per key; RPD resets at midnight Pacific. https://aistudio.google.com/docs/rate-limits [1P]
- That page, as fetched, showed **no free-tier numbers for the text models**; the active limits are in the AI Studio dashboard.
- Third-party readings from Sept-Oct 2026: Flash about **5 RPM, 20 RPD**; Flash-Lite about **15 RPM, 500 RPD**; Pro 0 on free. https://aiplug.work/en/blog/gemini-free-tier-limits , https://www.aifreeapi.com/en/posts/gemini-api-rate-limits-per-tier **[unconfirmed; other blogs claim 1,500 RPD]**
- Gemini 3.x has thinking on by default, adding tokens and latency. https://aistudio.google.com/docs/troubleshooting

---

## Facts that matter for a small free-tier demo

1. **Call count is likely the scarcest resource.** If Flash is 20 RPD, a 10-call pipeline gives 2 runs a day; Flash-Lite at 500 gives about 50. Check the dashboard before fixing the design. (Figures unconfirmed.)
2. **Agreement is strong that code should own** control flow, step order, retries, stop rules, state, validation, lint/parse checks and file writing; the model does planning, code and judgement (Anthropic, Stripe, 12-factor, Temporal).
3. **Parallel coding agents are not supported by the evidence** (Anthropic 2025, Cognition 2025/2026). A clean-context reviewer is supported (Cognition), with the caveat that LLM reviewers are both lenient and over-critical.
4. **Multi-role pipelines cost tokens** (about 15x chat for multi-agent) and fail mostly through design faults; added harness parts become dead weight as models improve.
5. **Deterministic checks first, at most 2-3 fix rounds.**
6. **Schema validity is not correctness**, several schema keywords are silently ignored, and code wrapped in JSON has scored worse.
7. **Verification needs execution**; compile-only checks miss real bugs. A free Worker gives 10 ms CPU per step and (background) no eval, so where generated code runs is an open design question.
8. **Workflows free gives durable steps** (1,024 steps, unlimited wall time per step, 3-day retention), enough for a demo on paper; 10 ms CPU is the thing to measure.
9. **An append-only event log** covers resume, progress UI and debugging at once.
10. **Tests the generator cannot edit, plus an explicit "cannot satisfy this" exit,** reduce test gaming.
