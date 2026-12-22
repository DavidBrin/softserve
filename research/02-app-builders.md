# Prompt-to-app builders: research report (lane 02)

Researched 2026-12-22.

Evidence tags:
- **[1P]** vendor's own docs or blog. Pages were read through a summarising fetch tool, so wording is paraphrased, not quoted.
- **[code]** repository source at HEAD on 2026-12-22, fetched as raw files and read, not run.
- **[2nd]** secondhand: blog, review, community post, leaked text.
- **[search]** only a search-result summary of the page was seen; lower confidence.
- **Unconfirmed** means no adequate source was found.

No product was used hands-on. Visual layout claims come from documentation only.

---

## 1. Cross-product comparison

| Product | Intake and pre-build | During / after layout | Preview | Code and export | Error fixing |
|---|---|---|---|---|---|
| Lovable | Prompt box; question cards; Plan mode | Chat plus Preview / Code / Files tabs; activity cards | Hosted live preview (mechanism unconfirmed) | Code tab; ZIP is paid | "Try to fix" button, 10 free per day-window |
| Bolt.new | Prompt; Plan toggle | Chat plus preview; toggle to code view | WebContainer (in browser) | Files + editor + terminal; ZIP download | Show Bolt the error; restore version |
| v0 | Prompt bar; Plan mode preset | Chat; Preview, Code, Design tabs; Console | Vercel Sandbox VM | Code viewer; ZIP; GitHub | Deterministic + small-model autofixers; "Fix with v0" |
| Replit Agent | Prompt, output type, mode; plan as task list | Agent chat plus Preview | Running app in Replit; browser testing | File tree; "Download as zip" | Self-testing in a browser; checkpoints |
| Base44 | One-at-a-time questions; Plan mode with progress panel | Chat plus preview; optional questions at right | Hosted preview | Code tab; ZIP is paid and not portable | Free "Fix it" on crash |
| AI Studio Build | Prompt, "AI chips", speech, "I'm Feeling Lucky" | Chat plus right-hand preview with Code tab | Live preview, React + Node server | ZIP, GitHub, Cloud Run | Prompt the agent; agent verifies updates |
| Claude Artifacts | Chat | Panel beside chat | Sandboxed iframe | View, copy, download | "Try fixing with Claude" |
| bolt.diy | Prompt, provider/model pick | As Bolt | WebContainer | As Bolt | Error alert with "Ask Bolt" |
| Open Lovable | Prompt or URL clone | Chat plus sandbox iframe | Vercel Sandbox or E2B | Generated files | Truncation recovery, package install |
| Dyad | Desktop app; questionnaire, plan mode | Chat plus preview panel (code, console, problems) | Local dev server in iframe | Local files | Type-check tool and Problems panel |
| LlamaCoder | Prompt (plus screenshot) | Chat plus Code/Preview viewer | esbuild-wasm in browser, iframe | ZIP (JSZip) | One-shot auto-fix |

---

## 2. Per product

### 2.1 Lovable
- **Intake.** Homepage prompt box with a mode picker (Build default); a prompt can be typed before sign-up and attachments added from a chat actions menu. [search] https://docs.lovable.dev/introduction/getting-started
- **Questions.** One question per card above the chat input; choose an option or write your own. The intended default is labelled "Lovable's pick" and Lovable usually keeps building while you decide. It waits when there is no pick, when the question concerns a new project's look, when a step is hard to undo, or in Plan mode. "Skip" keeps the pick. [1P] https://docs.lovable.dev/tips-tricks/troubleshooting
- **Plan mode.** Never modifies code. Plan contains overview, key decisions/assumptions/constraints, components/data/APIs, step order, optional diagrams. Editable; Approve or Skip; saved to `.lovable/plan.md`. Each plan message costs a credit. [1P] https://docs.lovable.dev/features/plan-mode
- **Progress.** Activity cards for file edits, commands, searches, browser tests, subagent research; "Details" opens a timeline and file changes; task list on larger builds; elapsed time and credits shown per message. [1P] https://docs.lovable.dev/tips-tricks/troubleshooting
- **Code view.** Code tab: file tree left, tabbed editor, search; read-only on Free. [1P] https://docs.lovable.dev/features/code-mode
- **Export.** Whole-project ZIP is paid; single-file download and Git sync on all plans. [1P] same URL, and https://docs.lovable.dev/introduction/faq
- **Errors.** "Try to fix" scans logs; 10 free fixes, each replenishing 24h after use; publish is blocked while the build fails. Docs advise against resending the same prompt: investigate, revert, or plan. [1P] https://docs.lovable.dev/tips-tricks/troubleshooting
- **Stack.** TanStack Start (newer) or React + Vite (older), PostgreSQL via built-in backend or Supabase; users cannot choose another framework. The docs do not say why. [1P] https://docs.lovable.dev/introduction/faq
- **Preview mechanism and system prompt:** unconfirmed; no first-party publication found.

### 2.2 Bolt.new
- **Plan mode.** Toggle before submitting; discuss and plan without code changes; "Implement this plan" switches to Build. [search] https://support.bolt.new/best-practices/discussion-mode , https://bolt.new/blog/bolt-new-plan-mode
- **Layout.** Default is chat plus preview. A `<>` icon at top centre switches to Code view: file list, editor (save rebuilds), and a bottom panel with tabs Bolt / Publish Output / Terminal. [1P] https://support.bolt.new/building/using-bolt/code-view
- **Preview.** WebContainer: Node.js running in the browser. [code, via bolt.new and bolt.diy] https://github.com/stackblitz/bolt.new
- **Constraints.** Node-only backends; any browser frontend framework; no PHP or Python. [1P] https://support.bolt.new/reference/supported-technologies.md
- **Export.** Download project as ZIP from the project title menu, desktop only. [search] https://support.bolt.new/building/using-bolt/projects-files
- **Errors.** Docs say Bolt checks code for errors but cannot test the app or see the preview, so it may report a fix while the page looks the same; describe what you see; restoring a version costs no tokens. [1P] https://support.bolt.new/troubleshooting/issues . Preview docs: copy the terminal error from Code view into chat. [search] https://support.bolt.new/troubleshooting/preview-issues
- **Context limits.** Docs suggest keeping files to roughly 500 to 700 lines and one change at a time. [1P] https://support.bolt.new/troubleshooting/issues
- **System prompt.** The original is open source: https://github.com/stackblitz/bolt.new (app/lib/.server/llm/prompts.ts). That repo was last pushed 2024-12, so it is not the current hosted product.

### 2.3 v0 (Vercel)
- **Intake.** Prompt bar; upload from computer or import from GitHub via "+". [1P] https://v0.app/docs/faqs
- **Plan mode.** A preset instruction. [search] https://v0.app/docs/agentic-features ; a community post says it can ask clarifying questions on the first prompt [2nd] https://community.vercel.com/t/from-prompt-to-plan-building-with-intention-in-v0/31022
- **Layout.** Preview tab, Code tab (select lines to comment into the next prompt), Design tab (click elements, restyle, Apply creates a new version), Console with Logs and Terminal. [1P] https://v0.app/docs/quickstart , https://v0.app/docs/sandbox
- **Preview.** Per-chat Vercel Sandbox VM with full Node; detects Next.js, Vite, generic Node; 30-minute initial timeout, extended in 10-minute steps, 24h cap. Replaced an older browser preview. [1P] https://v0.app/docs/sandbox
- **Stack.** Next.js, React, TypeScript, Tailwind, shadcn/ui. [1P] https://v0.app/docs/faqs
- **Export.** Code export and GitHub sync [1P] faqs; "Download ZIP" from the project menu [search] https://v0.app/changelog
- **Architecture (most useful published pipeline found).** [1P] https://vercel.com/blog/how-we-made-v0-an-effective-coding-agent (Jan 2026)
  - LLM-generated code "can have errors as often as 10% of the time"; the success metric is a working site in the preview, not a blank screen or error.
  - Three layers: (1) dynamic system prompt injecting current library knowledge when intent is detected (embeddings + keywords), kept stable for prompt-cache hits, plus curated code samples in a read-only filesystem; (2) "LLM Suspense", rewriting the stream in flight, e.g. replacing a nonexistent lucide-react icon import with the closest real one in under 100 ms without a model call, and shortening long URLs to save tokens; (3) autofixers, deterministic plus a small fine-tuned model, e.g. adding a missing `QueryClientProvider`, completing `package.json` dependencies, repairing JSX/TS errors, under 250 ms, run only when needed.
  - The post reports a double-digit increase in success rate.
- **Deploy errors.** "Fix with v0" sends logs; free-use allowance for paid plans. [search] https://v0.app/docs/deployments
- **Vendor-partner benchmark** (93% error-free generation) comes from Fireworks: https://fireworks.ai/blog/vercel [2nd, search]

### 2.4 Replit Agent
- **Intake.** Chat; choose Output type (e.g. Website) and mode in the prompt box. Docs advise stating one outcome, observable success criteria, and what not to build yet. [1P] https://docs.replit.com/build/your-first-app
- **Plan.** `/plan` or plain language; ordered task list to review and approve; the plan view shows success criteria, out-of-scope items, build steps. [1P/search] https://docs.replit.com/core-concepts/agent , https://docs.replit.com/learn/build-with-agent
- **Progress.** In chat, ending with an artifact card and a running Preview; kanban task system for background tasks. [1P] as above
- **App testing.** Real browser; you watch the agent's cursor; replay video afterwards; "take over" button if stuck; not after every message; web apps only; paid modes. [1P] https://docs.replit.com/features/agent/app-testing
- **Recovery.** Checkpoints with rollback. [1P] https://docs.replit.com/core-concepts/agent
- **Export.** File tree three-dot menu, "Download as zip" (fallback `zip -r` in shell). [search] https://docs.replit.com/help/projects-and-files
- **System prompt:** unconfirmed.

### 2.5 Base44
- **Intake.** Prompt box; if key details are missing the AI asks one question at a time before building (answer, free text, or skip). Plan mode fills four sections: intent/goal, audience/roles, core flows, design, with a checkmark per section, then offers four working design previews of the main screen. Attachments: images, PDFs, spreadsheets, documents. [1P] https://docs.base44.com/Getting-Started/starting-from-your-first-prompt
- **Using wait time.** Optional questions appear on the right during the first build and feed the build. A detailed first prompt can take 10 to 15 minutes; after 10 minutes a "might be stuck" message appears. [1P] same
- **Discuss mode.** Plan shown above the chat box; approve or reject; question counter such as 1/3 with skip. [1P] https://docs.base44.com/Building-your-app/AI-chat-modes
- **Errors.** Broken page shows an inline fix button (free on paid plans, credits on Free) and copyable technical details. [1P] same
- **Export.** ZIP needs a paid plan and the code still depends on Base44 to run. [search] https://docs.base44.com/documentation/building-your-app/developer-tools
- **Preview mechanism, stack internals, system prompt:** unconfirmed.

### 2.6 Google AI Studio Build mode
All [1P] https://aistudio.google.com/docs/aistudio-build-mode unless noted.
- Prompt box with AI chips and speech input; "I'm Feeling Lucky"; remix from gallery.
- Live preview on the right; Code tab in the preview pane with direct editing; annotation mode (draw/highlight on the UI and describe the change).
- React client plus Node.js server runtime by default; packages installed automatically; Gemini key is server-side and never sent to the client. Android output is Kotlin/Compose.
- Export ZIP (needs `GEMINI_API_KEY` at the host), two-way GitHub sync, publish to Cloud Run.
- Runs on the "Antigravity Agent", which manages multiple files and verifies updates.
- Preview sandbox internals and system prompt: unconfirmed.

### 2.7 Claude Artifacts
- Opens in a window beside the conversation; legacy artifacts (made before 2026-09-16) have view code / copy / download; newer template artifacts export via Share > Export. Errors show "Try fixing with Claude", which copies the error into a new message; success not guaranteed. [1P] https://support.claude.com/en/articles/9487310-what-are-artifacts-and-how-do-i-use-them
- Sandboxed iframe on a separate origin (claudeusercontent.com) with a strict CSP; a curated library list; browser storage restricted. [2nd, search; conflicting sources] https://fast.io/resources/claude-artifacts-guide/
- Leaked 2024 prompt text: single-file artifacts, external scripts only from cdnjs, no other libraries installed. [2nd, may be stale] https://gist.github.com/dedlim/6bf6d81f77c19e20cd40594aa09e3ecd

---

## 3. Open-source projects (from source)

### 3.1 bolt.diy (MIT, ~20k stars, pushed 2026-12-04)
https://github.com/stackblitz-labs/bolt.diy
- **Output protocol.** `<boltArtifact id title>` wrapping `<boltAction type="file" filePath="...">` (full file body), `type="shell"`, `type="start"`. Prompt: full file content, never diffs; create files before dependent commands; one artifact per response. `app/lib/common/prompts/new-prompt.ts`
- **Streaming parser.** `app/lib/runtime/message-parser.ts` scans incrementally for the tags and fires artifact-open, action-open, action-stream (partial file content, so files appear live), action-close; it strips a partial closing tag from streamed content.
- **Fallback parser.** `enhanced-message-parser.ts` (~450+ lines) guesses files from ordinary markdown fences (path line before fence, filename comment, "create X:" phrasing, JSON that looks like package.json). It exists because many models ignore the tag protocol.
- **Executor.** `action-runner.ts` runs actions serially through a promise chain; only file actions execute while still streaming; `start` is non-blocking with a 2 s delay; statuses pending/running/complete/aborted/failed.
- **Preview.** `WebContainer.boot({coep:'credentialless', forwardPreviewErrors:true})`; previews follow `server-ready`/`port` events; uncaught exceptions and unhandled rejections inside the preview become an alert (`app/lib/webcontainer/index.ts`, `stores/previews.ts`).
- **Error loop.** The alert's "Ask Bolt" button posts "*Fix this preview error*" plus the stack as a new user message (`app/components/chat/ChatAlert.tsx`). It is user-triggered, not automatic.
- **Length limit.** Truncated replies are continued with a `CONTINUE_PROMPT`, capped at `MAX_RESPONSE_SEGMENTS = 2`.
- **Prompt constraints.** Node in-browser: no native binaries, Python stdlib only, use Vite, prefer Node scripts over shell; the prompt has a long "avoid generic design" section.
- **Known Gemini/weak-model failure** (older issues): code printed in chat, no files created. https://github.com/stackblitz-labs/bolt.diy/issues/517 , https://github.com/stackblitz-labs/bolt.diy/issues/666 , https://github.com/stackblitz-labs/bolt.diy/issues/1487 [search]

### 3.2 Open Lovable (MIT, ~29k stars, pushed 2026-10-09)
https://github.com/firecrawl/open-lovable
- **Protocol.** `<file path="...">...</file>`, `<package>`/`<packages>`, `<command>`, optional `<edit>` blocks applied by the paid Morph service. `app/api/generate-ai-code-stream/route.ts`
- **Parsing.** `apply-ai-code-stream/route.ts` regex `<file path="([^"]+)">([\s\S]*?)(?:</file>|$)` tolerates missing close tags, dedupes preferring complete versions, then falls back to markdown fences with `path="..."`, a "Generated Files:" format, and fences with a filename comment. Packages are inferred from `import` statements.
- **Truncation recovery.** After streaming, counts open/close tags and unmatched braces, then re-prompts to regenerate each truncated file.
- **Model settings.** `maxTokens: 8192`, temperature 0.7, retry with backoff on service-unavailable.
- **Preview.** Remote sandbox (Vercel Sandbox default, or E2B) running Vite on 5173, shown in an iframe with `sandbox="allow-scripts allow-same-origin allow-forms"`. Needs a second vendor account beyond the LLM key.
- **Constraints.** Template owns config files; the model is told never to create package.json, vite or tailwind config.
- README lists Gemini among supported providers.

### 3.3 Dyad (Apache-2.0 outside `src/pro`, ~23k stars, pushed 2026-12-20)
https://github.com/dyad-sh/dyad
- **Protocol.** `<dyad-write path description>`, `<dyad-rename>`, `<dyad-delete>`, `<dyad-add-dependency>`, plus search/replace and SQL tags. Parser (`src/ipc/utils/dyad_tag_parser.ts`) is a regex that also strips stray markdown fences inside the tag and XML-unescapes. `response_processor.ts` applies with `safeJoin` path containment and git-commits each turn.
- **Prompt rules.** One write per file, always the entire file, no TODOs/placeholders, do not overengineer. Default rules in `src/prompts/system_prompt.ts`: React, TypeScript, React Router, shadcn/ui, Tailwind, lucide; main page `src/pages/Index.tsx`; overridable by a project `AI_RULES.md`.
- **Plan mode** (`src/prompts/plan_mode_prompt.ts`): explore, ask, write plan, explicit accept then `exit_plan`. Plan order: overview, UI/UX, considerations, technical approach, steps, code changes, testing. No code in plan mode.
- **Questionnaire tool** (`src/pro/.../planning_questionnaire.ts`, note: `src/pro` licence): schema-enforced 1 to 5 questions, type text/radio/checkbox, at most 3 options each, free text always allowed.
- **Checks.** TypeScript diagnostics are parsed into structured problems (`src/ipc/processors/tsc.ts`), surfaced in a Problems panel and a `run_type_checks` agent tool.

### 3.4 LlamaCoder (MIT, ~7k stars, pushed 2026-10-22)
https://github.com/Nutlope/llamacoder
The closest analogue to a no-infrastructure demo.
- **Two prompts** (`lib/prompts.ts`): an architect prompt producing a short MVP plan (2 to 3 features, max 5 files, single page, no backend or external APIs, under ~300 words "so it stays within the coding model's output budget"), then a coding prompt.
- **Protocol.** Markdown fences carrying the path: ```` ```tsx{path=src/App.tsx} ````; only changed files on iteration.
- **Constraints.** React + TS + Tailwind v4, preinstalled shadcn, short icon list, Recharts, Framer Motion, date-fns; relative imports; no arbitrary Tailwind values; no gradients; no external API calls.
- **Preview.** No server sandbox: esbuild-wasm bundles the files in the browser (`lib/preview/bundle.ts`, with a result cache), dependencies via an import map (`lib/preview/html.ts`), rendered in an iframe that reports ready/error/metrics by `postMessage`; a watchdog handles previews that never report; missing packages are named explicitly (`components/code-runner-react.tsx`).
- **Auto-fix** (`lib/chat-auto-fix.ts`): sends "The code is not working. Can you fix it? Here's the error:"; allowed only on the latest file-bearing reply and never twice in a chain (no loop). Special case: if the model emitted fences without paths, it reports that as the problem instead of the misleading "Cannot resolve" symptom.
- **Export.** ZIP built client-side with JSZip (`code-viewer.tsx`); share pages.

### 3.5 E2B Fragments (Apache-2.0, ~6k stars, pushed 2026-12-21)
https://github.com/e2b-dev/fragments
- **Structured output instead of tag parsing**: a zod schema (`lib/schema.ts`) with commentary, template, title, description, dependencies, install command, port, `file_path`, `code`. The schema is for a **single file** (multi-file version is commented out).
- Fixed templates (Next.js, Vue, Streamlit, Gradio, Python interpreter); the server writes the file into a 10-minute E2B sandbox and returns a URL, shown in an iframe.

---

## 4. Documented complaints

- **Error loops and credit burn.** Lovable's own docs warn against resending the same prompt (above). Third-party write-ups describe fix-breaks-something-else loops consuming credits: https://mcstarters.com/blog/lovables-debugging-loop-of-death-explained-2026/ [2nd; rescue-service vendor]; https://designrevision.com/blog/why-developers-switch-from-lovable-survey-results.md [2nd; vendor survey, statistics unverified]; https://ca.trustpilot.com/review/lovable.dev?page=3 [2nd, anecdotes].
- **v0 credits.** https://community.vercel.com/t/is-v0-dev-a-development-tool-or-just-a-credit-burning-scam/21087 [2nd; thread title seen only]
- **Broken output.** XDA's three-tool test: Bolt did not deliver a fully working app after six re-prompts, and free allowance went to debugging that never succeeded. https://www.xda-developers.com/tried-vibe-coding-a-real-app-in-bolt-v0-and-lovable/ [2nd, search; one small test]
- **False "fixed".** Bolt's docs acknowledge it (section 2.2).
- **Generic look.** Commonly described as Inter/Roboto, purple-to-indigo gradient, centred hero, three rounded icon cards. https://dev.to/alanwest/why-every-ai-built-website-looks-the-same-blame-tailwinds-indigo-500-3h2p [2nd; the Tailwind-causation theory is speculation]. No complaint found tied specifically to Lovable or v0 by a primary source. Countermeasures seen in code: bolt.diy asks for distinctive design and itself mentions gradients and glows; LlamaCoder bans gradients outright.
- **Security** issues in generated apps (missing row-level security) are reported for Lovable; out of scope for a no-user demo. https://dev.to/aladdinx/5-vibe-coding-risks-we-found-testing-4-ai-app-builders-1-shared-every-users-data-db0 [2nd, search]

## 5. Gaps
- No first-party architecture or system prompt for Lovable, Replit, Base44, AI Studio; leaked-prompt collections for these were not examined.
- Lovable, Base44, AI Studio preview sandboxing: unconfirmed.
- First-screen and split-pane geometry is under-documented; "chat left, preview right" is stated for Dyad's prompt and AI Studio's right-hand preview, not confirmed everywhere.
- Gemini free-tier rate limits were not in this lane.

---

## Facts that matter for a small free-tier demo

1. **Three preview routes exist.** (a) In-browser bundling plus iframe (LlamaCoder: esbuild-wasm + import map): no server compute and no extra account; limited to frontend code and an allowed dependency list. (b) WebContainer (Bolt): runs Node and npm in the browser; needs cross-origin isolation headers (https://webcontainers.io/guides/configuring-headers) and a commercial licence only for for-profit production use, not prototypes (https://webcontainers.io/enterprise). (c) Remote sandbox (v0, Open Lovable, Fragments): needs a second vendor and timeouts to manage.
2. **Every product pins the stack.** Lovable, v0, Dyad, LlamaCoder fix framework and libraries; configs and UI components are pre-supplied so the model writes less and breaks less. Open-source prompts forbid touching config files.
3. **Small plans keep output inside limits.** LlamaCoder caps at 2 to 3 features and 5 files; Open Lovable uses 8192 max output tokens and still needs truncation recovery; bolt.diy caps continuations at 2.
4. **Output parsing is a real failure point.** Tag protocols break on some models (bolt.diy needed a large fallback parser; early Gemini issues). Observed defences: whole-file writes only, tolerate missing close tags, strip inner fences, detect pathless fences, detect unclosed tags and unbalanced braces and re-request just that file, or use schema-constrained output (Fragments, single file there).
5. **Much error repair is deterministic.** v0 fixes imports, dependencies and missing providers without a full model call; Dyad turns `tsc` output into structured problems; bolt.diy and LlamaCoder capture runtime errors from the preview and send the text back.
6. **Bound the fix loop.** LlamaCoder allows one automatic fix per chain; Lovable and Bolt docs both say repeating the same prompt does not help.
7. **A check of generated code is not a check of the running app.** Bolt says it cannot see the preview; Replit drives a real browser to close that gap, as a paid feature.
8. **Intake pattern that recurs:** a few skippable multiple-choice questions with a marked default (Lovable, Base44, Dyad: 1 to 5 questions, max 3 options), then an editable plan with Approve. Base44 asks extra questions during the build to fill wait time.
9. **Progress pattern that recurs:** a task list or action cards with per-file events, files appearing as they stream, expandable detail.
10. **After-build pattern:** Preview and Code as tabs beside the chat, file tree, ZIP download (client-side JSZip is sufficient in LlamaCoder). ZIP is often a paid feature in commercial products.
