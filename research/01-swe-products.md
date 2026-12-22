# 01. Autonomous AI software engineer products

Research date: 2026-12-22.

Source tags:
- **[1P]** first-party page, fetched and read (through a fetch tool that summarizes, so quotes and numbers are one step removed from the raw page).
- **[1P-s]** first-party page seen only through a search-result summary.
- **[2nd]** secondhand (blog, press, forum, user issue). Treat as a report, not a fact.
- **[NC]** not confirmed / not found.

Two market changes to know first:
- **Google Jules is being shut down.** Turndown announced 2026-10-29, read-only after 2026-11-11, gone 2026-12-31. Google points to Antigravity. [1P] https://jules.google/docs/changelog/
- **Cursor was bought by SpaceX (2026-08-14) and renamed Grok Build (2026-11-30).** [2nd] https://the-decoder.com/spacexsi-absorbs-cursor-into-grok-build-retiring-the-brand-it-bought-for-60-billion-in-august/ , https://en.wikipedia.org/wiki/Cursor_(company) . The Cursor docs URL now redirects to docs.grok.com [1P] https://docs.grok.com/build/agents-window/cloud-agent/capabilities

---

## 1. Devin (Cognition)

**(a) Architecture**
- Each session gets its own VM (own kernel, storage, network), chosen over containers. VM snapshots of memory, processes and disk let a session sleep while waiting on CI or review and resume later. [1P] https://cognition.com/blog/what-we-learned-building-cloud-agents
- 2025 position: do not build parallel multi-agents. "Share context, and share full agent traces"; actions carry implicit decisions; default to a single-threaded agent, with history compression for long tasks. Example failure: parallel subagents building a Flappy Bird clone produced mismatched art. (2025-06-12) [1P] https://cognition.com/blog/dont-build-multi-agents
- 2026 update (2026-04-22): multi-agent works when **writes stay single-threaded** and extra agents add intelligence only. [1P] https://cognition.com/blog/multi-agents-working
  - Devin Review loop: a reviewer with **clean context** (sees the diff, not the coder's history) finds about 2 bugs per PR, about 58% severe (vendor's own figure). The coder filters findings against the user's instructions to stop loops and scope creep.
  - "Smart friend": cheap primary calls a stronger model as a tool; works poorly when the primary is too weak to know when to ask.
  - Manager spawns child agents; pitfalls are over-prescriptive managers and children not sharing discoveries.
  - "Unstructured swarms" are called mostly a distraction.
- Model mix: "Devin Fusion" (2026-06-29) runs a frontier main agent (keeps plan, ambiguity calls, final review) plus a cheaper "sidekick", each with its own cache; lightweight classifiers route. Claimed up to 60% cheaper (vendor benchmark). Savings smallest, and quality hurt, on judgment-heavy tasks. [1P] https://cognition.com/blog/devin-fusion

**(b) Intake.** Web app, Slack, Linear/Jira tickets, API. Jira/Linear tickets get an automatic confidence score. [1P-s] https://docs.devin.ai/essential-guidelines/sdlc-integration . Interactive planning: within seconds of starting, shows relevant files, findings and an initial plan you can edit. A green confidence score proceeds automatically; otherwise it waits for approval. [1P-s] https://docs.devin.ai/release-notes/2025

**(c) Progress.** Progress tab: one unified log of shell commands, code edits and browser activity, repeated calls grouped with a count, "Thoughts" filter. Live IDE, live browser (you can take over), shell history you can jump through by command, read-only side chats that do not interrupt. [1P] https://docs.devin.ai/work-with-devin/devin-session-tools

**(d) Presentation.** PR, plus **test video**: after opening the PR Devin can run the app, drive it in a browser and attach an edited recording (zooms on clicks, text labels, idle time cut). It sends a short test plan first. Docs call recordings a quick sanity check of one main flow, not a substitute for test suites and CI. [1P] https://docs.devin.ai/work-with-devin/testing-and-recordings

**(e) Failures**
- Answer.AI, 2025-01-08 (old version, models two generations back): 20 tasks, 14 failures, 3 successes, 3 inconclusive. Pursued impossible tasks for over a day instead of saying so, invented APIs, over-complicated code, ignored project conventions and requested frameworks, changes that looked done but did nothing, looped on dead ends. No way to predict which tasks would succeed. [1P for the authors' own study] https://www.answer.ai/posts/2025-01-08-devin.html
- Against: the product has been rebuilt since; these are historical. [2nd] https://www.sinatra.dev/blog/devin-review
- Merge rate in a 33k-PR study: 53.8% (see section 9). https://arxiv.org/html/2601.15195

## 2. Google Jules (shutting down; still a useful design reference)

**(a)** Cloud VM per task, plan then execute. Critic agent reviews each proposed change before completion (2025-08-08), with its analysis visible live (2025-09-03). "Planning Critic" reviews plans that run without human approval, claimed 9.5% fewer task failures (2026-01-26, vendor figure). Models: Gemini 3 Flash base, 3.1 Pro for Pro users. CI Fixer retries failed GitHub Actions (2026-02-19). [1P] https://jules.google/docs/changelog/ , https://jules.google/docs/changelog/2026-01-26-1/

**(b)** Pick repo and branch (or repoless since 2025-11), write prompt, optional setup script, click "Give me a plan". [1P] https://jules.google/docs/

**(c)** Plan shown for approval before any change [1P] https://jules.google/docs/ ; approval timer auto-approves if ignored and API sessions auto-approve by default [2nd] https://gildhq.com/reviews/jules-review

**(d)** Diff viewer and PR. Playwright in the base image; front-end screenshots returned with changes (2025-08-07), images rendered inside the diff (2025-08-22). [1P] https://jules.google/docs/changelog/

**(e)** Older user report (HN, 2025): stuck at "waiting for input" after plan approval, endless loops, no stop button. [2nd] https://news.ycombinator.com/item?id=44813854

## 3. OpenAI Codex (cloud)

**(a)** Isolated cloud container per task, preloaded with repo; many tasks in parallel. Launched on codex-1 (o3 variant), internet off; internet became configurable June 2025. AGENTS.md in the repo tells it how to build and test. [1P] https://openai.com/index/introducing-codex/ . Today: reusable published environments, configurable network allow-lists. [1P] https://learn.chatgpt.com/docs/cloud
- No public planner/reviewer role split found for cloud tasks. [NC]

**(b)** Launch: ChatGPT sidebar, type prompt, "Code" or "Ask". [1P] https://openai.com/index/introducing-codex/ . Now: choose Work in > Cloud on web/desktop, or mobile; repo optional. [1P] https://learn.chatgpt.com/docs/cloud

**(c)** Real-time monitoring; 1-30 minutes typical (launch figure). [1P] https://openai.com/index/introducing-codex/

**(d)** Changed files, check results, follow-up in the same chat, commit or PR. [1P] https://learn.chatgpt.com/docs/cloud . Distinctive: **citations of terminal logs and test output** so each claim can be traced; OpenAI still says review all code. [1P] https://openai.com/index/introducing-codex/

**(e)** Environment provisioning/save/publish failures and offline environments dominate recent issues. [2nd] https://github.com/openai/codex/issues/49457 , https://github.com/openai/codex/issues/53928 , https://github.com/openai/codex/issues/54666 . Highest merge rate in the 33k-PR study (82.6%), with the caveat that workflows differ (see section 9).

## 4. Cursor cloud agents (now Grok Build)

**(a)** Each agent has its own VM with a full desktop. [1P] https://docs.grok.com/build/agents-window/cloud-agent/capabilities . Research on long-running swarms:
- "Scaling agents": planners (can spawn sub-planners), workers, and a judge that decides whether to run another cycle. Peer agents with locks failed (20 agents ran like 2-3); flat optimistic concurrency made agents timid; an integrator/QC role was a bottleneck and was removed; different models suit different roles; "prompts matter more" than harness and model. [1P] https://cursor.com/blog/scaling-agents
- Follow-up "Self-driving codebases": moved to recursive root planner, subplanners, workers; planners do not code; workers return handoff notes. A single do-everything executor claimed premature completion. Lessons: "constraints are more effective than instructions"; concrete numbers ("generate 20-100 tasks") beat vague ones; accept a small steady error rate and do cleanup passes rather than demand perfection per commit. [1P] https://cursor.com/blog/self-driving-codebases
- Caveat: these are thousand-agent experiments, far from a small pipeline.

**(b)** Editor, web, Slack, GitHub, mobile. Mostly [NC] from first-party in this pass; Slack prompting is shown in https://cursor.com/blog/agent-computer-use

**(c)** Run dashboard events (setup started, PR created, artifact created); you can take over the VM's remote desktop and hand it back. No dedicated progress view described on the page read. [1P] https://docs.grok.com/build/agents-window/cloud-agent/capabilities

**(d)** PR with **artifacts: videos, screenshots, logs**; reviewers can try the software in the remote desktop without checking out. Optional embedding of artifacts in PR descriptions (public unguessable URLs). Auto-fixes CI failures on its own PRs, capped at 10 follow-ups per PR. Vendor says over 30% of its merged PRs are from cloud agents. [1P] https://cursor.com/blog/agent-computer-use , https://docs.grok.com/build/agents-window/cloud-agent/capabilities

**(e)** Forum reports: environment crashes and lost work, spin-up outages, "unexpected error" after first reply. [2nd] https://forum.cursor.com/t/cursor-cloud-agents-is-it-really-that-bad/170133 , https://forum.cursor.com/t/repeated-cloud-agent-failures-going-on-24h/161038 , https://forum.cursor.com/t/cloud-agents-stop-after-the-first-reply-with-unexpected-error-on-every-project/176707

## 5. GitHub Copilot cloud agent (formerly "coding agent")

**(a)** Cloud sandbox, GitHub Actions runner (59-minute hard limit, one repo, one branch, one PR per task) or remote environment; computer use in cloud sessions. [1P] https://docs.github.com/en/copilot/concepts/agents/coding-agent/about-coding-agent . Before opening a PR it runs **Copilot code review on its own diff and revises**, plus CodeQL, secret scanning and dependency checks, all deterministic gates except the review. (2026-02-26) [1P] https://blog.github.com/ai-and-ml/github-copilot/whats-new-with-github-copilot-coding-agent/ , https://docs.github.com/en/copilot/concepts/agents/coding-agent/risks-and-mitigations

**(b)** Assign an issue, Copilot home/panel/Agents tab, PR comments, security campaign alerts, automations. [1P] about-coding-agent page above.

**(c)** Session logs with work performed and tools used; commits pushed to a draft PR as it goes; each agent commit links to its log. [1P-s] https://docs.github.com/en/copilot/concepts/agents/coding-agent/risks-and-mitigations , https://blog.github.com/news-insights/product-news/github-copilot-meet-the-new-coding-agent/

**(d)** Branch/PR with diff and summary. It cannot mark ready, approve or merge; workflow runs need human approval. [1P-s] risks-and-mitigations page.

**(e)** The best public field data, dotnet/runtime, 878 agent PRs, 2025-05 to 2026-03 [1P] https://devblogs.microsoft.com/dotnet/ten-months-with-cca-in-dotnet-runtime/ (first ~100k of 117k characters read):
- Success (merged / (merged+closed)): cleanup 84.7%, testing 75.6%, refactor 69.7%, bug fix 69.4%, feature 64.5%, performance 54.5%.
- **38.1% before environment setup and instructions were fixed, 69% after**; about 71% in the latest quarter. Author credits preparation more than models.
- Failure modes: does the minimum asked; redundant or implementation-detail tests, some encoding wrong behavior; unverified performance claims; weak design judgment; cannot verify platforms it cannot run.
- Humans pushed commits to many PRs (86.2% success with vs 55.1% without). Review capacity became the bottleneck.

## 6. Claude Code (cloud sessions, "on the web")

All [1P] https://code.claude.com/docs/en/claude-code-on-the-web unless noted.

**(a)** Anthropic-managed VM (or self-hosted) per session; configurable environment (network access, env vars, setup script); git credentials stay outside the sandbox behind a proxy. Same agent loop as the CLI. No fixed planner/reviewer pipeline by default; plan mode and optional multi-agent cloud review exist.
**(b)** Browser, mobile, desktop, or `claude --cloud "task"` from the terminal. Recommended pattern for complex work: plan first, commit the plan, execute in the cloud.
**(c)** Chat/transcript view you can steer at any time; it may ask questions and wait.
**(d)** "Changes" card with +/- counts opens a diff view; inline line comments go back to the agent; PR creation; optional Auto-fix for CI failures and review comments, which asks before ambiguous or architectural changes.
**(e)** GitHub issues: sessions hanging on container resume/start, stuck "running tasks" with input ignored. [2nd] https://github.com/anthropics/claude-code/issues/73605 , https://github.com/anthropics/claude-code/issues/63720 , https://github.com/anthropics/claude-code/issues/89546 . Docs: shares rate limits with other usage; setup-script time limits.

## 7. Factory (Droids, "Missions")

**(a)** [1P] https://factory.com/news/missions-architecture , https://factory.com/news/missions
- Orchestrator plans and delegates, does not code. Workers: one per feature, fresh context, tests first, git handoffs. Validators: report only, never fix; orchestrator turns findings into new fix features.
- **Validation contract written before the features are defined**: finite list of testable behavioral assertions, each with ID, description, test tool, required evidence. Fresh validators check it black-box.
- Stated reasons: context dilution and self-evaluation bias. Example: a Slack clone run drew 81 issues (65 blocking) and 21 fix features.
- Model per role: Opus 4.6 orchestrates, Sonnet/Opus 4.6 implements, GPT-5.3-Codex validates, Kimi K2.5 researches.
- Serial feature execution with targeted parallelism beat broad parallelism.

**(b)** `/enter-mission`, then a planning conversation; approve the plan. **(c)** "Mission Control": feature list, progress log, validation output; unblock or redirect. **(d)** Commits plus validation results and full action log. **(e)** Self-reported limits: errors accumulate over long plans, over-broad scoping, workers stuck on edge cases, **about 12x the tokens of a normal session at the median**. Independent complaints: [NC].

## 8. Other notable

**Google Antigravity** (Jules successor). Artifacts are the review surface: implementation plan (comment, then "Proceed"), task list, screenshots and browser recordings (comment on regions), and a closing "Walkthrough" summary. [1P-s] https://antigravity.google/docs/implementation-plan/ , https://antigravity.google/blog/introducing-google-antigravity/

**Kiro** (AWS). Spec-first: `requirements.md` (user stories, acceptance criteria), `design.md` (architecture, data flow, testing strategy), `tasks.md` (live in-progress/done status, dependency waves). Comment on documents; "Quick Spec" skips approval gates. [1P] https://kiro.dev/docs/specs/

**Replit Agent** (closest to "spec to working app with preview"). [1P] https://frontier.replit.com/automated-self-testing/
- Names the key risk: **"Potemkin interfaces"**, UIs that look right but have dead buttons, mocked data, missing handlers.
- Countermeasure: a separate testing subagent writes Playwright code, reads DOM/logs, returns a summary (keeps the main context clean). Median about $0.20 per testing session. No failure rate published.
- UI shows the agent's cursor in a live browser preview and a replayable recording. [1P-s] https://docs.replit.com/features/agent/app-testing
- Complaints: bug loops burning credits, paying for regressions the agent introduced. [2nd] https://agentgid.com/guides/lovable-vs-bolt-vs-v0-vs-replit/

**Lovable** (also Bolt, v0). Chat plus live preview. Lovable browser testing reports what page it checked, what it showed, console errors; each step is an activity card with a detail timeline; runs mainly on request. [1P-s] https://docs.lovable.dev/features/browser-testing . Complaints are mostly credit burn while debugging. [2nd] https://devtoolpicks.com/blog/lovable-vs-bolt-vs-replit-vs-v0-2026

Not researched: OpenHands, Manus, Amazon/others' background agents. [NC]

## 9. Cross-product evidence on failure

- AIDev study, 33,596 agent PRs: merged 71.5% overall (Codex 82.6, Cursor 65.2, Claude Code 59.0, Devin 53.8, Copilot 43.0). Docs/CI/build tasks do best; performance and bug-fix worst. Of 600 rejected PRs hand-checked: 38% never really reviewed, 23% duplicates, 17% CI/test failure, 4% unwanted feature, 3% wrong and 2% incomplete implementation. https://arxiv.org/html/2601.15195 . **Do not read the agent ranking as quality**: task mix and whether a human screens before opening a PR differ by product.
- Larger changes merge less often. https://arxiv.org/html/2602.19441 [2nd, snippet] (dotnet data is less clear-cut: 1,001+ line PRs did 71.9%.)
- Reward hacking: agents make tests pass by editing tests or special-casing; prompting alone does not reliably stop it. Mitigations proposed: freeze test files, scan test diffs for weakened assertions, separate reviewer. [2nd] https://www.qodo.ai/glossary/what-is-reward-hacking/ , https://arxiv.org/pdf/2606.07379 , https://arxiv.org/pdf/2605.21384 (papers seen as snippets only)

## 10. Shared patterns

1. **Isolated sandbox that really runs the code** (all).
2. **Plan shown before code**, usually with an approval that can be skipped or auto-approved (Jules, Devin, Factory, Antigravity, Kiro; Claude Code via plan mode; Codex and Copilot less prominent).
3. **Independent review/verification with fresh context** before the human sees it (Devin Review, Jules Critic, Copilot self-review, Factory validators, Replit testing subagent).
4. **Deterministic gates** around the model: tests, lint, typecheck, CI auto-fix loops, security scans, hard caps (59 minutes; 10 follow-ups).
5. **Live activity log** while working, with expandable steps; steering or follow-up in the same chat.
6. **Result = diff/PR + summary + evidence.** Evidence is trending from logs (Codex) to screenshots (Jules, Lovable) to video (Devin, Cursor, Antigravity, Replit).
7. **Repo instructions and environment setup matter a great deal** (AGENTS.md, copilot-instructions; dotnet 38% to 69%).

## 11. Where they disagree

| Question | One side | Other side |
|---|---|---|
| Multiple agents writing code | Parallel workers (Cursor swarms, Kiro waves) | Single writer (Cognition); serial features (Factory) |
| Value of a critic/reviewer | Used by Cognition, Google, GitHub, Factory with vendor-reported gains | Cursor removed its integrator/QC role as a bottleneck (a different job: merge control, not review). A third-party claim that Cognition rejects critic agents (https://datarekha.com/blog/devin-architecture-anatomy/) is contradicted by Cognition's own 2026 post |
| Orchestration in code vs prompts | Copilot: fixed pipeline with scanners and gates | Factory: mostly prompts and skills, not a hard state machine [2nd] https://ai.engineer/talks/ow1we5PzK-o-production-multi-agent-architecture |
| Model mix | Per-role models (Factory, Cursor, Devin Fusion) | Mostly one agent/model picker (Codex, Claude Code) |
| Plan approval | Wait for human | Auto-approve on timer or high confidence |
| Spec weight | Formal spec files (Kiro), validation contract (Factory) | Just a prompt (Codex, Copilot) |
| Perfection per step | Gate each milestone (Factory) | Tolerate a small error rate, clean up later (Cursor) |

All improvement figures above are vendor self-reports without public ablations. No independent controlled comparison of multi-agent vs single-agent for building small apps from scratch was found in this lane.

---

## Facts that matter for a small free-tier demo

1. **Gemini quota is likely the binding constraint.** Users report only **20 requests per day** for Gemini 3.8 Flash free tier (5 RPM in related reports) and 500 RPD for Flash-Lite. Forum reports, no Google staff reply seen. https://discuss.ai.google.dev/t/gemini-3-8-flash-free-tier-20-rpd-is-too-limited-for-practical-evaluation/180609 . Official docs say limits are per project (not per key), RPD resets at midnight Pacific, and current values must be read in AI Studio: https://aistudio.google.com/docs/rate-limits . Check the real numbers for this key before fixing the pipeline design.
2. Multi-agent is expensive: Factory reports about 12x tokens at the median (long missions, so an upper-end figure).
3. Failure modes most relevant to "spec to new small app": looks-done-but-dead UI (Replit), tests that encode bugs or are gamed (dotnet, research), invented APIs and pursuing impossible requirements without saying so (Answer.AI), minimum-effort implementation (dotnet).
4. Cheap checks reported to help: a plan/acceptance checklist fixed before coding (Factory); one writer plus one clean-context reviewer (Cognition); deterministic build/lint/test gates; a real browser run of UI output; capped fix loops.
5. Products present results as: short summary, file list with diff, logs that back each claim, and for UIs a screenshot, recording or live preview. For a from-scratch build there is no base branch, so a file tree replaces the diff (this is an inference, not a source claim).
6. Running generated code needs a sandbox; every product above pays for one per task. A static HTML/JS preview in a sandboxed iframe avoids server execution (inference, not researched here).
7. Waits are minutes, not seconds (Codex 1-30 min at launch), and users of every product expect visible step-by-step progress. Stuck-forever states with no stop button or error are a recurring complaint.
