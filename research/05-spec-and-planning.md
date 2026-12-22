# 05. Spec creation, requirements and planning

Research date: 2026-12-22. Lane: how a request becomes a spec and a plan, what can be machine-checked, when to ask the user, and the case against spec-driven development (SDD).

**How to read the labels.** "Source read" means I downloaded the file and read it. "Fetched" means a page summarised by the fetch tool (a small model), so exact wording may differ. "Snippet" means search-result text only; treat as unconfirmed. Recent arXiv papers are mostly preprints.

## 1. Bottom line

- The tools converge on three artifacts (requirements, design, tasks), stable IDs, scenario-style acceptance criteria and a checkbox task list. High confidence.
- Much of their checking is done by an LLM following a prompt, not by code. OpenSpec ships a real code validator; spec-kit's consistency analysis is an LLM prompt. High confidence.
- Evidence that ambiguity hurts generated code is fairly solid. Evidence that a full SDD process improves outcomes is thin and mixed. Medium confidence.
- Models usually do not ask when they should, and vary widely in how they ask. Spec-kit caps questions at 3 (specify) and 5 (clarify). No study gives a user-tolerance number. Medium-high confidence.

## 2. The tools

### 2.1 AWS Kiro (fetched, first-party docs)

- Artifacts: `requirements.md` (or `bugfix.md`), `design.md`, `tasks.md`. Workflows: Requirements-First or Design-First, with approval gates between phases. **Quick Spec** generates all three in one pass with no gates, for well-understood features. https://kiro.dev/docs/specs/
- Requirements: user stories with acceptance criteria in EARS, pattern `WHEN [condition/event] THE SYSTEM SHALL [expected behavior]`. https://kiro.dev/docs/specs/feature-specs/
- Design: architecture, sequence diagrams, data flow, error handling, testing strategy. https://kiro.dev/docs/specs/
- Tasks: discrete items with live status; optional sub-tasks marked `*`; "run all" builds a dependency graph and runs independent tasks in concurrent waves. https://kiro.dev/docs/specs/
- Analyze Requirements: reasons across the whole requirement set for inconsistencies, ambiguities, conflicting constraints, unstated assumptions and missing edge cases; raises each as a question with suggested fixes, free text or dismiss. Can take minutes. The page does not say whether a formal solver is used. https://kiro.dev/docs/specs/analyze-requirements/
- Correctness: properties ("for any inputs where preconditions hold, behaviour is true") are derived from EARS requirements, linked back to requirement and task, run as property-based tests, optional by default. IDE only. https://kiro.dev/docs/specs/correctness/
- **Unconfirmed:** the `_Requirements: 1.1, 2.3_` line under each task is widely copied, but I saw it only in third-party reimplementations. https://skills.lc/feiskyer/codex-settings/kiro-skill

### 2.2 GitHub Spec Kit (source read)

- Flow: constitution, specify, clarify, plan, tasks, analyze, implement. Templates: https://github.com/github/spec-kit/tree/main/templates
- **Spec template** (https://raw.githubusercontent.com/github/spec-kit/main/templates/spec-template.md): prioritised user stories (P1, P2, P3), each with "Why this priority", "Independent Test" and Given/When/Then scenarios; Edge Cases; `FR-001` requirements using MUST; Key Entities; measurable `SC-001` success criteria; Assumptions. Unclear items are marked `[NEEDS CLARIFICATION: question]`.
- **Plan template** (https://raw.githubusercontent.com/github/spec-kit/main/templates/plan-template.md): Summary, Technical Context (language, dependencies, storage, testing, platform, project type, constraints, scale), a Constitution Check **gate**, project structure with real paths, and a "Complexity Tracking" table that must justify each violation.
- **Task format** (https://raw.githubusercontent.com/github/spec-kit/main/templates/commands/tasks.md): `- [ ] T001 [P] [US1] Description with exact file path`. Checkbox and ID required; `[P]` only if different files and no open dependencies; `[US#]` required in story phases and forbidden elsewhere. Phases: Setup, Foundational (blocks all stories), one per story by priority, Polish. Tests are optional unless requested. This line is easy to parse with a regex.
- **Specify rules** (https://raw.githubusercontent.com/github/spec-kit/main/templates/commands/specify.md): at most **3** `[NEEDS CLARIFICATION]` markers, only where the choice materially affects scope or UX and has no reasonable default, ranked scope > security/privacy > UX > technical; otherwise guess and record it under Assumptions. A quality checklist is validated and revised up to **3 iterations**, then remaining issues are reported.
- **Clarify rules** (https://raw.githubusercontent.com/github/spec-kit/main/templates/commands/clarify.md): maximum **5** questions per session, one at a time, never preview later ones; 2-5 options with a recommended one, or a short answer of at most 5 words; a "why it matters" line; only questions that materially affect architecture, data model, tasks, tests, UX or compliance. Coverage is scored Clear / Partial / Missing across a fixed taxonomy (scope, data model, UX flow, non-functional, integrations, edge cases, constraints, terminology, completion signals, placeholders).
- **Analyze** (https://raw.githubusercontent.com/github/spec-kit/main/templates/commands/analyze.md): read-only passes for duplication, ambiguity (vague adjectives such as fast, scalable, secure, intuitive, robust; TODO, ???, placeholders), underspecification, constitution violations, coverage gaps (requirement with no task, task with no requirement) and inconsistency (terminology drift, ordering contradictions). Severity CRITICAL to LOW; findings capped at 50; coverage % reported. Task-to-requirement mapping is allowed to be inferred by keyword, and the whole pass is run by the LLM.

### 2.3 OpenSpec (source read and fetched)

- Model: `openspec/specs/<capability>/spec.md` is current truth; each change lives in its own folder with `proposal.md` (intent, scope in/out, approach), `specs/` **delta** files (`## ADDED|MODIFIED|REMOVED|RENAMED Requirements`), `design.md` (decisions with rationale, file changes) and `tasks.md` (numbered checkbox groups, 1.1, 1.2). https://raw.githubusercontent.com/Fission-AI/OpenSpec/main/docs/concepts.md
- Format: `### Requirement: name`, a SHALL/MUST statement, then `#### Scenario: name` with WHEN/THEN bullets. Specs describe observable behaviour only. "Lite" specs are the default; "Full" only for high-risk work. Same URL.
- **Code validator** (https://unpkg.com/@fission-ai/openspec/dist/core/validation/validator.js and `constants.js`): requirement must contain SHALL or MUST and at least one scenario; a scenario lacking a trigger or outcome step is flagged (warning, fails under `--strict`); duplicates and cross-section conflicts in deltas are errors; Why section 50-1000 characters; requirement text over 500 characters warns; more than 10 deltas suggests splitting; placeholder purpose text is detected. This is the clearest existing example of plain-code spec linting. It checks structure, not truth.

### 2.4 BMAD-METHOD

- Current major version is v7 ("small changes go straight to build"; larger work goes through shared specs, UX, architecture, tickets). https://raw.githubusercontent.com/bmad-code-org/BMAD-METHOD/main/README.md
- Planning: `tickets.toml` lists stories in build order with permanent ID, outcome, verification check, requirement coverage and prerequisites; story files hold atomic EARS requirements, verification checks, boundaries and references. Before approval, checking agents verify requirement coverage, dependency cycles and missing shared setup. Advice: the first story should prove the riskiest end-to-end path. https://docs.bmad-method.org/plan/plan-an-epics-stories/
- Older v4 line: QA gate per story with PASS / CONCERNS / FAIL / WAIVED, mapping each acceptance criterion to tests (snippet). https://app.unpkg.com/bmad-method@4.35.0/files/bmad-core/data/bmad-kb.md
- A user reported the create-story template did not require tasks to cite acceptance-criterion numbers (snippet; fix status unknown). https://github.com/bmad-code-org/BMAD-METHOD/issues/1002

### 2.5 Tessl

- The `spec-driven-development` tile: `.spec.md` with frontmatter `name`, `description`, required `targets` (source paths or globs), and inline `[@test] path` links placed next to the requirement they verify. https://tessl.io/registry/tessl-labs/spec-driven-development/2.0.1/files/docs/spec-format.md
- I found no evidence that the links are enforced by code.
- The original Tessl Framework experimented with 1:1 spec-to-file generation; the same spec produced different code on repeated runs. https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html

## 3. Machine-checkable requirements engineering

### 3.1 EARS

- Generic form: `While <precondition>, when <trigger>, the <system> shall <response>`. Zero or more preconditions, zero or one trigger, exactly one system name, one or more responses. Patterns: ubiquitous (no keyword), state-driven (While), event-driven (When), optional feature (Where), unwanted behaviour (If/Then), and complex combinations. https://alistairmavin.com/ears/
- For: cheap, needs no tool, used by Kiro and BMAD, claimed use at Airbus, NASA, Rolls-Royce and others. Against: the page offers no quantitative data and promotes the author's training. I found no study of EARS specifically improving LLM code correctness.
- A regex can confirm the shape, not that the trigger or response is meaningful.

### 3.2 Given/When/Then

- Each scenario: context, event, observable outcome; recommended 3-5 steps; `Then` should check output (UI, message, report), not internal state. https://cucumber.io/docs/gherkin/reference/
- A comparison of direct generation against a Gherkin intermediate step found readability and coding-practice gains, with hand-written Gherkin best (snippet). https://arxiv.org/html/2506.06509

### 3.3 INVEST

- Independent, Negotiable, Valuable, Estimable, Small, Testable. https://xp123.com/articles/invest-in-good-stories-and-smart-tasks/
- Only partly checkable: "Small" (counts), "Independent" (no dependency edges or shared files) and "Testable" (has at least one scenario or test) have proxies. Valuable and Negotiable need judgement.

### 3.4 Ambiguity and requirement smells

- Smella (Femmer et al.) detects eight smells from ISO 29148 (subjective language, ambiguous adverbs/adjectives, loopholes, non-verifiable terms, comparatives, superlatives, negatives, vague pronouns) with average precision **59%** and recall **82%**. Subjective language was very precise (about 0.96); negatives and vague pronouns were poor (about 0.25-0.33). Per-smell numbers are approximate. The authors treat findings as review prompts, not verdicts. https://ar5iv.labs.arxiv.org/html/1611.08847
- NASA word list: "as appropriate", "etc.", "and/or", "but not limited to", "this/these"; unverifiable: flexible, easy, sufficient, safe, adequate, robust, user-friendly, fast, small, large, quickly, maximize, minimize. https://www.nasa.gov/reference/appendix-c-how-to-write-a-good-requirement/
- INCOSE Guide to Writing Requirements v4 has rules against vague terms, escape clauses and open-ended clauses (secondary summary; I could not download the official sheet, and rule numbers vary). https://www.jamasoftware.com/requirements-management-guide/writing-requirements/incose-requirements-writing-guide/
- Does it matter for LLMs?
  - For: across 1,304 tasks, ambiguity cut Pass@1 by about 7.2 points on average (worst 32 points); models flagged ambiguity with high recall but about 50% precision and rarely located it (localisation at most 23%). https://arxiv.org/html/2604.21505
  - Against a simple lexical fix: smell density was generally associated with lower correctness, but nothing survived multiple-comparison correction and no smell category consistently mattered most. https://arxiv.org/html/2609.29208

### 3.5 Traceability

- NASA: every requirement uniquely numbered and traced both ways to a higher need. https://www.nasa.gov/reference/appendix-c-how-to-write-a-good-requirement/
- A traceability matrix is then just the join of requirement IDs to scenario IDs, task IDs, files and test names. Kiro, spec-kit, BMAD and Tessl each keep part of this (sections 2.1-2.5).
- Limit: a link proves a claim of coverage, not that the task or test actually satisfies the requirement.

## 4. Ask or assume

### 4.1 Do models ask well on their own?

- Ambig-SWE (ICLR 2026): on underspecified SWE-bench issues, interaction with a simulated user improved results by up to 74% over non-interactive; the best model recovered 89% of fully-specified performance. Most models default to not asking. Detection accuracy ranged from about 0.47 to 0.89 by model and prompt, several near chance (0.50). Average questions asked: 2.6 to 6.0. https://arxiv.org/html/2502.13069v3
- ClarifyCodeBench (419 tasks, 1-3 true ambiguities each): models generally under-ask. **Gemini-2.5-Flash was the exception and over-asked** (+0.57 rounds versus required, 2.22 turns average) while its turn-discounted key-question score was only 0.29, so many questions missed the point. Performance drops as ambiguities stack up; more "thinking" helped detection only marginally. Hardest types: collection semantics, comparison rules, ordering/atomicity. https://arxiv.org/html/2607.00711v2
  - The Gemini result is for 2.5 Flash; current free-tier models may behave differently.
- HumanEvalComm: models often generate code anyway when descriptions are incomplete or contradictory (snippet: over 60% of responses). https://arxiv.org/html/2406.00215
- ClarifyGPT: detect ambiguity by sampling several solutions and comparing their behaviour on generated inputs, then ask only when they disagree. Reported large gains on ambiguous subsets (snippet figures). Costs several extra calls. https://arxiv.org/pdf/2310.10996

### 4.2 How many questions do users tolerate?

- **No study found that measures an abandonment threshold.** The closest theory paper says nobody has measured how annoyance builds and recovers. https://arxiv.org/pdf/2612.26901 (read pages 1-5)
- It argues the cost is driven by *unneeded* questions, which make later ones costlier. It cites evidence that good clarifying questions did not lower search-session satisfaction while poor ones did, with lasting effect, and that another study's users listed too many or too general questions as a weakness. Same URL.
- A 24-person study reportedly saw no satisfaction drop from 3 to 7 questions (snippet, via the same paper).
- Controlled experiment, 180 people, 2 two-option questions per scenario (decision tasks, not coding): asking raised satisfaction and the sense of being understood, **but** users reviewed answers less (55s vs 81s) and accepted more responses unchanged, including wrong ones (60% vs 46%). https://arxiv.org/html/2611.01087v1
- Practitioner caps (design choices, not evidence): spec-kit 3 and 5 (section 2.2).

### 4.3 Stating assumptions

- Spec-kit's pattern is the main documented alternative: guess from context and industry norms, list every guess under Assumptions, ask only for the few choices with no reasonable default. https://raw.githubusercontent.com/github/spec-kit/main/templates/commands/specify.md
- I found no controlled study comparing "state assumptions and proceed" with "ask first" for end users.

## 5. Plan validation by code

- Precedents: OpenSpec's validator (section 2.3); BMAD's coverage and cycle checks, though run by agents (2.4); Kiro's dependency waves (2.1).
- File ownership: a planner that partitions work into disjoint file scopes and merges in topological order reported zero structural merge conflicts, 13 down to 0 in scripted scenarios (snippet). https://arxiv.org/pdf/2610.07261 . In sampled agent PR pairs about 42% of conflict signals were structural, such as both creating the same file (snippet). https://arxiv.org/html/2607.04697v2 . Disjoint files do not prevent semantic mismatches (names, signatures).
- A gated SDD audit (author's own projects): the executor mostly stayed inside declared files and a file-inventory check caught the one stray change; the orchestrator, which ran and judged its own checks, was the weak point. Supports enforcing checks in code, outside the model. https://arxiv.org/abs/2611.05094
- Is parallelism worth it? Parallel coding subagents raised hidden-test pass rates only about 1-5 points on random tasks at up to 3.8x the cost. https://arxiv.org/abs/2611.33893
- MAST (1,642 traces): step repetition 15.7%, reasoning-action mismatch 13.2%, unaware of termination 12.4%, disobeys task spec 11.8%, incorrect verification 9.1%, incomplete or no verification 8.2%, task derailment 7.4%, failure to ask for clarification 6.8%, premature termination 6.2%. Loops and termination are things code can bound. https://arxiv.org/html/2503.13657v3

## 6. The case against SDD

- Overhead: Kiro turned a small bug into 4 user stories and 16 acceptance criteria ("sledgehammer to crack a nut"). Spec-kit produced many repetitive files; the reviewer preferred reviewing code, thought plain AI coding would have been faster, and saw agents ignore or over-apply instructions despite checklists. https://www.martinfowler.com/articles/exploring-gen-ai/sdd-3-tools.html
- Waterfall: the risk appears when everything is specified up front; the defence is small iterations per change. https://www.scrum.org/resources/blog/spec-driven-development-isnt-waterfall-unless-youre-using-it-way and https://dev.to/pacheco/spec-driven-development-isnt-waterfall-but-it-keeps-ending-up-there-4eei (snippets)
- Drift: the argument is that specs go stale like any design document (snippet; page refused fetch). https://dzone.com/articles/spec-driven-development . OpenSpec's delta-and-archive model is the direct response. For a one-shot generator, drift mainly means code diverging from the spec within one run.
- Extra context can hurt: LLM-written repository context files did not improve agent success (about -0.5% and -2%, not significant) and raised cost about 20%+; human-written ones gave a non-significant +2.4%. Recommendation: keep instructions minimal. https://arxiv.org/html/2602.11988 (context files, not feature specs)

Evidence for structure:
- Documenting pre/post-conditions before writing tests raised bug detection by 9.8 points and branch coverage by 2.5 on Google production bugs. https://arxiv.org/abs/2608.17177
- A 267-word specification preamble cut violations of its own named rules from 148 to 23 over 250 pairs (five models, single author). The security hypothesis largely failed, and it caused more empty replies. https://arxiv.org/abs/2609.23270
- Spec Kit Agents: adding repository grounding and validation hooks gained only +0.15 on a 1-5 LLM-judged score. https://arxiv.org/abs/2604.05278

Net: short, specific constraints and testable behaviour have support. Long multi-document ceremony for small tasks does not. I found no controlled study showing a full SDD pipeline beats a good single prompt on small greenfield apps.

## Facts that matter for a small free-tier demo

### Facts

1. Both Kiro and BMAD scale ceremony down for small work (Quick Spec; straight to build). Spec-kit's full chain drew the loudest overhead complaints.
2. Each artifact and review pass is at least one model call. Free-tier limits are per project, vary by model and change; check the live page for the chosen model rather than trusting any number here. https://ai.google.dev/gemini-api/docs/rate-limits
3. Gemini supports JSON-Schema-constrained output (a subset of JSON Schema), so specs and plans can be emitted as data and rendered to markdown by code, instead of parsing markdown. https://ai.google.dev/gemini-api/docs/structured-output (snippet)
4. A Gemini model in one benchmark over-asked and missed key points, so question count is worth capping in code.
5. Asking questions can make users check results less carefully; visible assumptions and a preview partly address this (my inference, not tested).
6. Parallel file-writing adds cost for small gains; serial execution in dependency order avoids merge problems altogether.
7. Code checks prove structure, not meaning. A spec can pass every check and still be wrong. Tests written by the same model from the same misreading will agree with the code.

### Checks implementable as plain code

Thresholds are either from the named source or marked "tune" (no evidence behind a particular value).

**Input and intake**
1. File type allow-list, size cap, UTF-8 decode, no NUL bytes (tune).
2. Empty or too-short request detection (tune).
3. Question cap enforced by a counter (spec-kit: 3 markers, 5 questions).
4. One question at a time; 2-5 options with one recommended, or a short answer.
5. Every question carries a "why it matters" field and a default, so skipping records an assumption.

**Spec structure**

6. Schema validation: required sections present and non-empty.
7. Unique, well-formed IDs (FR-nnn, SC-nnn, US-n, Tnnn).
8. Each requirement contains SHALL or MUST (OpenSpec).
9. EARS shape regex; If requires then; at most one When trigger.
10. Each requirement has at least one scenario (OpenSpec, Tessl test link).
11. Each scenario has a trigger and an outcome step; 3-5 steps recommended (OpenSpec, Cucumber).
12. Requirement length warning above 500 characters (OpenSpec).
13. No leftover `[NEEDS CLARIFICATION]`, TODO, TBD, TKTK, ???, `<placeholder>`.
14. Weak-word lint (lists from NASA, spec-kit, Smella). Warn only; precision about 59% overall.
15. Open-ended and escape phrases: etc., and/or, as appropriate, where possible, but not limited to.
16. Near-duplicate requirements by normalised token overlap (tune).
17. One SHALL per requirement as an atomicity proxy.
18. Every assumption is listed, and every unanswered question maps to one.

**Traceability and coverage**

19. Every requirement has at least one task (explicit IDs, not keyword inference).
20. Every task cites at least one existing requirement, or is tagged setup/polish (flags gold-plating).
21. Every requirement or scenario maps to at least one test name, and the named test exists after generation.
22. No dangling references to unknown IDs, files or entities.
23. Coverage matrix and percentage rendered from the above.

**Task format and dependency graph**

24. Task line or object matches the required fields: ID, story, description, file paths (spec-kit).
25. Dependencies reference existing tasks; no self-dependency.
26. Cycle detection and topological order (Kiro waves, BMAD).
27. Setup/foundational tasks precede story tasks; higher priority first.
28. Tasks marked parallel have no path between them and disjoint file sets.
29. No orphan prerequisite: a file a task reads is produced earlier or already exists.

**File ownership**

30. Each planned file has exactly one owning task, or edits are explicitly ordered.
31. Paths are relative, inside the project, no `..`, no duplicates differing only in case, allowed extensions.
32. After each task, changed files equal declared files (inventory check).
33. Every planned file exists and is non-empty at the end; no undeclared files.
34. Entry point exists; local imports resolve; files parse.

**Scope and termination limits (tune all)**

35. Maximum user stories, requirements, tasks and files.
36. Maximum size per file and in total.
37. Allow-list of language/stack and dependencies, matched against what the sandbox and preview can run.
38. Maximum model calls and tokens per run; budget check before starting.
39. Maximum revision rounds (spec-kit uses 3), then report remaining issues rather than loop.
40. Stop on repeated identical output or an unchanged failure set.
41. Phase gates as a state machine: no phase starts until the previous artifact passes its checks.

## Gaps and unconfirmed

- Kiro's exact requirements and tasks templates are not published on the pages I read.
- INCOSE rule text not verified first-hand.
- Snippet-only items are labelled above; verify before quoting publicly.
- No direct evidence on question tolerance for code-generation users, or on EARS versus plain prose for LLM output.
