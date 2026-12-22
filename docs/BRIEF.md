# Research brief

Twelve cited reports sit in [`../research`](../research). This page records what they changed in the design. Many figures were read through a summarising fetcher or come from older models, so they set starting defaults, not facts about softserve.

## Used

| Decision | Evidence | Report |
|---|---|---|
| Code owns order, retries, stop rules, state and validation. Models only plan, write and judge. | Anthropic, Stripe, 12-factor agents and Temporal agree. | 07 |
| One writer. Other agents judge with a clean context. | At equal cost a single agent matched or beat parallel ones on repository work. | 01, 04, 07 |
| JSON for plans and verdicts, delimited text for source files. | Code inside JSON scored worse than fenced text (2024 models). | 03, 07 |
| Every requirement quotes the request or names an assumption. | Omission and misreading are the main failures. | 04, 12 |
| Requirement to file to test coverage is a hard gate. | Planning gaps caused about 56% of missed requirements in one Gemini study. | 04, 05 |
| Tests come from the spec, before the code, in a separate context. | Tests written after faulty code caught fewer faults. | 06 |
| A failing generated test may itself be wrong, so the fixer can dispute it and a separate judge rules. | Generated suites are often wrong. | 03, 06 |
| Two repair rounds, keep the best snapshot. | Two rounds gave about 76-95% of the total gain; repair can regress. | 03, 06 |
| Search/replace for repairs, whole files for new code. | Search/replace beat unified diff on Gemini 2.5 Flash. | 03 |
| UI checks click and type, not just load. | Dead but finished-looking interfaces are a common failure. | 01 |
| Fixed stack, small file cap. | Every app builder pins its stack; LlamaCoder caps at 5 files. | 02 |
| At most three questions, each with a default. | Models over-ask or miss the point; nobody has measured tolerance. | 05, 11 |
| Generated code runs in the visitor's browser, in an opaque-origin frame. | Free, and it is the only way to run it without a second vendor. | 09, 10 |
| Named stages, step N of M, honest "not checked" list. | NN/g guidance on long waits and on false transparency. | 11 |

## Rejected

- **Parallel code writers.** More calls, little gain at this size.
- **Agents chatting with each other.** Typed artifacts replace it.
- **Best-of-n.** Promising, but it multiplies calls against a daily quota.
- **Open-ended agent loop.** Unpredictable call count.
- **Unified diffs, and code inside JSON.**
- **WebContainers, Sandpack, remote sandboxes.** Licence, headers or a second vendor.
- **Cloudflare.** Gemini reportedly refuses some of its egress by location.
- **A server-side build that survives a closed tab.** The code has to run in the browser anyway, so runs are saved and resumed instead.
- **Showing model reasoning.** It invites trust it has not earned.

## Measured here

- On this key, Neon, Carbon and 3.1 Pro have no free quota. Argon and the 2.5 models are closed to new users.
- On one three-file task: 3.1 Flash-Lite 3.4 s, 3.5 Flash-Lite 17.9 s, 3.7 Flash 38.9 s. The other models returned 503 or stalled past 20 s.
- In Chromium and WebKit, an opaque frame loads multi-file modules through an import map of data URLs, accepts a storage stand-in, and can stop a worker. An endless loop in the frame's page froze the whole tab, so loops need a guard.
