# Academic work on multi-agent software engineering (as of 2026-12-22)

How to read this:
- Numbers come from each paper as extracted by a page-summarising fetch tool (PDF text extraction for two papers). Long pages were often read only in their first ~100k characters. Re-check any number before quoting it publicly.
- "[primary]" means the paper page was opened. "[abstract only]" means only the abstract was read. "Unconfirmed" means a search snippet or second-hand claim.
- Most 2026 papers are unreviewed preprints, often with one to three runs per setup.

## 1. The early role-play frameworks (2023-2024, old models)

| Work | Model, date | Result | Source |
|---|---|---|---|
| ChatDev (Qian et al.) | ChatGPT-3.5; 2023, v5 Jun 2024, ACL 2024 | Executability 0.88 vs MetaGPT 0.41 and GPT-Engineer 0.36; about 22.9k tokens vs 29.3k and 7.2k. Its own metrics and its own task set. | https://arxiv.org/html/2307.07924v5 |
| MetaGPT (Hong et al.) | GPT-4; 2023, v6 Oct 2024 | HumanEval/MBPP pass@1 +4.2%/+5.4% from executable feedback. Human revisions 2.25 to 0.83 on SoftwareDev. | https://arxiv.org/html/2308.00352v6 |
| AgentCoder (Huang et al.) | GPT-4; v3 May 2024 | HumanEval/MBPP 96.3/91.8 at 56.9k/66.3k tokens, vs MetaGPT 85.9/87.7 at 138k/207k and ChatDev 84.1/79.8 at 184k/259k. | https://arxiv.org/html/2312.13010 |
| MapCoder (Islam et al.) | GPT-3.5, GPT-4, Gemini Pro, Mistral-7B; May 2024 | HumanEval 93.9, MBPP 83.1. Competitive-programming tasks. Authors note heavy token use. | https://arxiv.org/html/2405.11403 |
| Self-collaboration (Dong et al.) [abstract only] | ChatGPT; 2023, v3 May 2024 | Pass@1 +29.9% to +47.1% relative to the base model. | https://arxiv.org/abs/2304.07590 |
| AgileCoder (Nguyen et al.) | GPT-3.5 Turbo; Jul 2024 | ProjectDev executability 57.8% vs ChatDev 32.8% and MetaGPT 7.7%; 36.8k tokens vs 7.4k and 3.0k; 444 s vs 120 s and 48 s. | https://arxiv.org/html/2406.11912 |

Note the disagreement: the same frameworks rank very differently across papers (MetaGPT executability is 0.41 in ChatDev's paper and 7.7% in AgileCoder's). Each framework looks best on its authors' own benchmark.

## 2. Which roles help (ablations)

### Evidence that specific parts help
- **Separate test writer (AgentCoder, GPT-3.5, 2024).** HumanEval/MBPP: programmer only 61.0/47.9; +test designer 64.0/62.3; +test executor 64.6/69.3; all three 79.9/89.9. Test accuracy was 61.0/51.8 when the coder wrote its own tests, against 87.8/89.9 with a separate test designer. https://arxiv.org/html/2312.13010
- **Role prompts and testing (ChatDev, GPT-3.5).** Executability 0.88 full; 0.58 without role prompts; 0.77 stopping after coding; 0.81 after review; 0.88 after testing. https://arxiv.org/html/2307.07924v5
- **PM, architect, project manager (MetaGPT).** Engineer only: executability 1.0, 10 revisions. All four roles: 4.0 and 2.5 revisions, cost $0.92 to $1.39. Very small sample; ablation model not named in the extracted table. https://arxiv.org/html/2308.00352v6
- **Debugger and planner (MapCoder, ChatGPT).** Removing the debugger cost 17.5% and removing the planner about 16.7%. https://arxiv.org/html/2405.11403
- **Tests, review, dependency graph (AgileCoder, GPT-3.5).** Removing test-suite writing: HumanEval 70.5 to 62.2. Removing review: to 68.9. Removing the code dependency graph (a programmatic component): ProjectDev executability 57.5% to 23.4%. https://arxiv.org/html/2406.11912

### Evidence against
- **Waterfall can hurt (Shafin et al., Nov 2025; GPT-4o-mini, DeepSeek-V3, Claude 3.5 Haiku; ClassEval).** Class pass@1, direct prompt vs full waterfall: 0.35 to 0.21, 0.46 to 0.32, 0.21 to 0.22. Testing was the most important stage inside the waterfall, yet the whole waterfall still lost to direct prompting on two of three models. https://arxiv.org/html/2511.09794v1
- **Designer role hurt (Zeng et al., Nov 2025; Gemini 2.5 Pro and Flash; E2EDevBench, 50 projects).** Requirement implementation rate, Flash/Pro: single 48.5/43.0; developer+tester 45.5/53.5; designer+developer+tester 22.6/32.8. So adding a tester helped Pro and slightly hurt Flash, and adding a designer hurt both badly. This is the closest study to our model family. https://arxiv.org/html/2511.04064
- **Planner and critic did nothing (Dylan et al., 2026; Qwen2.5-7B; ALFWorld/WebShop, not coding).** At equal prompt optimisation the team was +0.015 over one agent (p=0.80) at 1.8x cost. https://arxiv.org/html/2609.04217

### Value of agent-written tests
- **Little effect on issue fixing (Chen et al., Apr 2026; six models including Gemini 3 Pro, Claude Opus 4.5, GPT-5.2; SWE-bench Verified).** Prompting for or against tests left about 83% of task outcomes unchanged; no significant shift. Discouraging tests cut input tokens 33-49% on two models. This is bug fixing in existing repos, not greenfield. https://arxiv.org/html/2602.07900v2
- **Test quality decides the sign (Tao et al., Sep 2026; Qwen3.5-35B).** Resolved rate: no tests 61.2%; weak model's own tests 57.3%; GPT-5.6-sol tests 65.3%; oracle tests 69.4%. https://arxiv.org/html/2609.09133v1

## 3. Single versus multi-agent at equal budget

- **Parallel subagents for repository construction (Lyu, Yin, Zhang, Nov 2026; GPT-5.6/6/6.1 Sol in Codex, Opus 5.5 replication).** https://arxiv.org/html/2611.33893v1
  - Natural stop, GPT-5.6 Sol: ProgramBench 76.2 single vs 77.4 multi at about 3.2x cost; NL2Repo 67.7 vs 70.6 at about 3.8x. Rerun noise (about 7 points) exceeds the average gap.
  - At equal cost, single matches or beats multi on random tasks.
  - Multi helps on hard tasks (+8.8 points at about +275% cost). A one-sentence "probe the reference first" prompt got +6.7 at about +50% cost.
  - The multi-agent gain shrank across model generations: +8.8, +6.0, +2.8.
  - Only multi-agent runs ever ended with a program that did not build (2 of 30 extended runs vs 0 of 38).
- **Matched-budget re-evaluation (Kadam, Oct 2026; 13 current models in the extended grid).** At equal call budget, best-of-n sampling ranked by a static analyser matched or beat prompting, planning, self-refinement, a reviewer agent and retrieval. In a 66-technique head-to-head, 1 beat best-of-n beyond the confidence interval and 22 fell below it. Multi-agent pipelines used a median 7.98 calls per task. Mostly function-level code and quality metrics, budgets matched by calls not tokens, single author with LLM-assisted review. https://arxiv.org/abs/2610.38977
  - Same paper: analyser feedback loops did reduce static-analysis findings more than best-of-n, but did not improve the judged score.
- **Multi-hop reasoning, not code (Tran and Kiela, Apr 2026; Qwen3, DeepSeek-R1-distill, Gemini 2.5) [abstract only].** Single matched or beat multi at equal thinking tokens; the authors also report Gemini 2.5 budget-control artifacts that can inflate apparent multi-agent gains. https://arxiv.org/abs/2604.02460
- **Gap shrinks with stronger models (Gao et al., May 2025) [abstract only].** https://arxiv.org/abs/2505.18286
- **Scaling study, not coding-specific (Kim et al., Dec 2025, v3 Apr 2026) [abstract only].** Multi vs single ranged from +80.8% on decomposable tasks to -70% on sequential planning. https://arxiv.org/abs/2512.08296
- **Broad workflow comparison (Fu et al., v2 Oct 2026; GPT-4.1).** HumanEval single 85.0; multi-agent 61.1 to 94.7. MBPP single 68.5; all six multi-agent above it (72.2-76.2). Token use ranged from a third of single (CAMEL) to over 4x (ChatEval); more tokens did not reliably mean more accuracy. https://arxiv.org/html/2606.05670v2

## 4. Failure studies

**MAST (Cemri et al., "Why Do Multi-Agent LLM Systems Fail?", Mar 2025, v3 Oct 2025).** 1,642 traces, 7 frameworks (including MetaGPT, ChatDev), models GPT-4o, GPT-4, GPT-4o-mini, Claude 3.7 Sonnet, Qwen2.5-Coder, CodeLlama. https://arxiv.org/html/2503.13657v3
- Failure rates of 41% to 86.7% across open-source multi-agent systems.
- Top failure modes: step repetition 15.7%; reasoning-action mismatch 13.2%; unaware of termination conditions 12.4%; disobeying task spec 11.8%; incorrect verification 9.1%; no or incomplete verification 8.2%.
- By category (my sum of mode percentages): system design about 44%, inter-agent misalignment about 32%, verification about 24%.
- Fixes on ChatDev with GPT-4o: role/workflow change +9.4% success; adding a task-objective verification step +15.6%. Completion stayed low.
- Models are 2024 era. The percentages may not carry over; the categories appear again in 2026 work.

**E2EDevBench (Gemini 2.5, Nov 2025).** Of 1,000 unimplemented requirements: planning 55.8% (omission 27.9%, misreading 22.2%, architecture 5.6%), execution 38.6% (cascading dependencies 21.0%), verification 5.7%. https://arxiv.org/html/2511.04064

**Parallel sub-agents (Han Li et al., Oct 2026; GPT-5.4, Claude Opus 5, Kimi K3; 2,124 runs).** Concurrency did not consistently improve success; token use 1.41-3.31x; mean runtime went up in 14 of 15 agent-benchmark combinations. LoopsBench gained up to 14.3 points; SWE-bench Verified gained nothing (Claude Code fell 24.0 points). 804 failure instances: shared state/merge 33.2%, execution governance 29.0%, orchestration 28.5%, context 9.3%. Benefits came from complementary work, competing alternatives, or independent validation. https://arxiv.org/html/2610.10263

## 5. Greenfield and repository-level benchmarks

| Benchmark | Task | Best results | Source |
|---|---|---|---|
| NL2Repo-Bench (Ding et al., v2 Jan 2026) | 104 Python libraries from a ~18.8k-token spec, upstream pytest | Average test pass rate: Claude Sonnet 4.5 about 40; Gemini 3 Pro 34.2; DeepSeek V3.2 27.6; GPT-5 21.7. Only 5 repos fully passed by the best. | https://arxiv.org/html/2512.12730v2 |
| E2E-SWE (Ding et al., Meta, Sep 2026) | 186 whole repos, 11 languages, median reference 7.4k LOC, hidden tests, all must pass | pass@1: Opus 5 67.7; Fable 5 65.3; GPT-5.6 Sol 61.2; Sonnet 5 43.1; **Gemini 3.8 Flash 36.7; Gemini 3.6 Flash 11.7**. Simple ReAct agent, up to 1M context and 1,000 turns. | https://arxiv.org/abs/2609.38335 |
| Zero2Repo (Yang et al., Sep 2026) | 11 tasks, specs 10.8k-33.4k words | Solved: GPT-6 Astra 10/11; Opus 5.5 9/11; Grok 4.7 7/11; about $45-49 per 11-task run. Every failing submission passed 89.9-99.4% of hidden tests. | https://arxiv.org/html/2609.38269v2 |
| Constraint Decay (Dente et al., May 2026) | 80 greenfield REST APIs | Assertion pass above 85% unconstrained for several open models; average drop about 30 points once architecture, database and ORM constraints are imposed; best constrained pass@1 8.3%. Logic errors about 71% of failures. | https://arxiv.org/html/2605.06445v1 |

The near-zero-to-90% spread between these reflects different scoring (all-tests vs fraction) and task design; they are not comparable.

**What limits performance:**
- Premature stopping and narrow self-checks. Qwen3-Thinking stopped early on 49% of NL2Repo tasks; GPT-5 often stopped to ask for confirmation. Same sources: NL2Repo, and https://arxiv.org/html/2611.33893v1
- Packaging and import errors (missing `__init__.py`, broken internal references) on NL2Repo.
- Agents check what they built rather than what the spec says (Zero2Repo).
- Missed requirements and planning errors (E2EDevBench).
- Visible tests matter enormously: showing the full test suite raised Claude Sonnet 4.5 from 40.2 to 59.4 on NL2Repo. https://arxiv.org/html/2512.12730v2
- Longer reasoning helps: E2E-SWE scores rose with reasoning effort until the second-highest setting, then saturated.

## 6. Shared artifacts, interface contracts, parallel generation

**For structured artifacts and contracts**
- MetaGPT: structured messages in a shared pool with role subscriptions (design; no isolated ablation read). https://arxiv.org/html/2308.00352v6
- AECP (Xue et al., Oct 2026; Claude Opus 4.8/4.6, Sonnet 5, DeepSeek V4 Flash, GLM-5.2; three workers). Artifact-only communication vs free chat: average test pass 0.521 vs 0.406, best or tied in 14 of 15 settings, 16.5% faster. But it used about 46% more tokens than a single agent, and single was best on easy tasks. https://arxiv.org/html/2610.06481v2
- Contract-Coding (Lin et al., Apr 2026; GPT-4o; five small games, 10 runs). Removing the contract: Plane Battle 100% to 65%, Gomoku to 85%. Removing parallel scheduling did not change success, only time (Roguelike 232 s vs 510 s). Hardest game 47% (Gemini Studio 63%). Tiny custom benchmark. https://arxiv.org/html/2604.13100
- Co-Coder (Xu Yang et al., May 2026; gpt-5-mini). An LLM writes a file-level blueprint (symbols, signatures, imports), a judge scores it (threshold 7/10, up to 3 rounds), and files are grouped by coupling and released in dependency order. Pass rate, DevEval: single 56.8%, naive file-parallel 57.7%, Co-Coder 68.1% at $0.25/$0.36/$0.18. CodeProjectEval: 20.1%, 23.3%, 34.1%. No component ablation. https://arxiv.org/html/2606.00953v1
- CodeTeam (Yifei Wang et al., Jun 2026, v2 Nov 2026; Qwen3.8-27B). NL2Repo test pass: single "vanilla" 33.3; ChatDev 39.5; MetaGPT 40.7; CodeTeam 48.2. But it used a median 44 calls and 332k+201k tokens; a compute-matched baseline reached 46.1. No attempt of 520 fully passed any task. https://arxiv.org/html/2606.22082

**Against or limiting**
- Naive file-based parallelism gained little and cost 44-60% more (Co-Coder baselines).
- Interfaces nobody owns become the failure point: in one case study, libraries split across subagents lost 69 of 76 tests that the single agent passed. https://arxiv.org/html/2611.33893v1

## 7. Planner decomposition granularity

No study found that directly varies subtask count or plan detail and measures code-generation success. This is a real gap (searched, not exhaustively).
- Self-planning (Jiang et al., 2023, v5 Oct 2025; model not named in abstract) [abstract only]: a plan step before code gave up to +25.4% relative Pass@1 over direct generation. https://arxiv.org/abs/2303.06689
- Planning-coding separation (Wentao Wang et al., Nov 2026; many models incl. GPT-5.6-Sol; function-level): a strong planner lifts small coders a lot (Qwen3.8-27B coder 71.05 vs GPT-5.6-Sol alone 66.86 on LiveCodeBench). Using one model for both gave no systematic advantage or disadvantage. Plan granularity not compared. https://arxiv.org/html/2611.04320v1
- File-level units are the usual granularity in Co-Coder and Contract-Coding (above). The evidence supports them as workable, not as optimal.

## Facts that matter for a small free-tier demo

1. **More agents is not automatically better.** At equal cost on repository tasks, single agents match or beat parallel multi-agent on typical tasks; gains concentrate on hard, long tasks and shrank with newer models. Confidence: medium (few runs, preprints, mostly frontier models).
2. **Role-play pipeline gains are mostly from 2023-2024 weak models.** Do not assume GPT-3.5 ablation sizes apply to current Gemini. Confidence: high that the results are old; unknown how much carries over.
3. **On Gemini 2.5, developer+tester was the only helpful multi-role shape, and only on Pro; adding a designer agent hurt badly** (one study, 50 tasks). Confidence: low-medium.
4. **The repeatedly useful ingredients are execution feedback, a test or check derived independently from the spec, and an explicit final check against the requirements.** Self-written tests from the same context are often weak; weak tests can hurt. Confidence: medium.
5. **Most failures are omissions and premature "done", not inability to write code.** Requirement-by-requirement traceability targets the largest observed bucket. Confidence: medium on the diagnosis; the benefit of traceability itself was not ablated in anything read.
6. **If files are generated in parallel, a signatures-and-imports contract plus dependency ordering is what the positive results have in common**; someone must own the integration points. Parallelism mainly buys time, and costs tokens (1.4-3.8x in coding studies). Confidence: medium.
7. **Cheap deterministic checks target known failures**: build/import/packaging errors and interface mismatches. Analyser-driven loops reduce lint findings but did not raise judged quality at matched budget. Confidence: medium.
8. **Model tier dominates.** Gemini 3.8 Flash 36.7% vs 3.6 Flash 11.7% on the same harness (E2E-SWE), against 67.7% for the best model. Which Flash model the free tier offers matters more than topology (inference; not tested in one study). Small demo apps are far below that benchmark's 7.4k LOC, so expect much better rates than these, though no paper read quantifies this for Gemini.
9. **Token and call budgets.** Framework runs range from 7k to 260k tokens for tiny tasks, and repository-scale runs use millions (Gemini 2.5 Flash single agent: 20.9M input tokens per project). Free-tier rate limits make chatty designs and long agent loops the main practical risk. Confidence: high on the numbers, limits themselves not researched here.
10. **Not found:** any head-to-head of single vs multi-agent on small greenfield web apps with current Gemini Flash; any direct study of plan granularity.

## Unconfirmed / not read
- Yin et al. 2025 on single agents matching multi-agent at equal tokens: seen only as a citation; not used above.
- RepoGenesis (arXiv 2601.13943), ParallACT (arXiv 2611.00314), Runtime-Structured Task Decomposition (arXiv 2605.15425): search snippets only.
