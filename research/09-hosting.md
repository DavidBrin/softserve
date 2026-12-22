# softserve: free hosting for a multi-minute LLM pipeline

Checked 2026-12-22. Workload: 10-40 LLM calls per run, 10-120 s each, progress streamed to the browser, then preview and download of a small codebase. Budget $0. Nothing was deployed and no accounts were created, so every platform behaviour below comes from documents, not from testing.

Markers: **[doc]** official docs, **[3p]** third-party or search summary only, **[unconfirmed]** could not verify or sources conflict, **[calc]** my arithmetic, **[local]** measured on this Mac. Most pages were read through a summarising fetch tool; quoted strings from curl or full-page fetches are the most reliable.

## 1. Cloudflare

### 1.1 Workers Free
Source unless noted: https://developers.cloudflare.com/workers/platform/limits/ [doc]

| Item | Free limit |
|---|---|
| Requests | 100,000/day, then error 1027 |
| CPU per HTTP request | 10 ms (waiting on fetch does not count). "Built-in flexibility" for infrequent overruns |
| Wall clock, HTTP | "no hard limit" while the client stays connected |
| Subrequests | 50 external per invocation; 1,000 to Cloudflare services |
| Simultaneous outgoing connections | 6 waiting for response headers; extras queue |
| Memory | 128 MB per isolate |
| Worker size | 64 MiB uncompressed |
| Startup | global scope must finish in 1 s |
| Cron triggers | 5 per account |

- Client disconnect: tasks "may be canceled". `waitUntil()` extends at most 30 s after response or disconnect.
- `request.signal` aborts on disconnect for compatibility dates from 2026-11-17, earlier via `enable_request_signal`: https://developers.cloudflare.com/workers/runtime-apis/request/ [doc]
- Runtime updates give in-flight requests a short grace period (30 s), so long streams can be cut: limits page and DO lifecycle page.
- At the cap: hard errors, no billing on Free. Daily limits reset 00:00 UTC: https://developers.cloudflare.com/workers/platform/pricing/ [doc]
- Terms: the Self-Serve Agreement has no non-commercial clause that I found. It bars collecting card data on sites receiving Free Services, and Cloudflare may suspend or end free service at its discretion: https://www.cloudflare.com/terms/ [doc]

### 1.2 Static assets
Requests to static assets are free and unlimited; 20,000 files, 25 MiB each. With `run_worker_first`, over-limit requests get 429 instead of the asset: https://developers.cloudflare.com/workers/static-assets/billing-and-limitations/ [doc]

### 1.3 Durable Objects (SQLite only on Free)
Sources: https://developers.cloudflare.com/durable-objects/platform/pricing/ , https://developers.cloudflare.com/durable-objects/platform/limits/ , https://developers.cloudflare.com/durable-objects/concepts/durable-object-lifecycle/ [doc]

| Item | Free limit |
|---|---|
| Requests | 100,000/day |
| Duration | 13,000 GB-s/day, billed at 128 MB per object |
| Rows read / written | 5M/day / 100,000/day (each `setAlarm` is one row written) |
| Storage | 5 GB per account; 1 GB per object on Free per the FAQ (one table says 10 GB) |
| Key+value or row | 8 MB (limits page) |
| CPU | 30 s per request, WebSocket message or alarm; reset by each incoming request/message (see caveat) |
| Wall clock | HTTP/RPC: unlimited while caller connected. Alarm handler: 15 min |
| Incoming WebSocket message | 32 MiB |

At the cap: "further operations ... may fail with an error". No charge.

**CPU caveat [unconfirmed].** The DO limits table lists 30 s for SQLite-backed objects with no Free/Paid split. The same page says DOs "have the same per invocation CPU limits as any Workers do", and Workers Free is 10 ms. A small test on a real Free account would settle it. Do not design CPU-heavy work around 30 s before that test.

**Can a DO keep a multi-minute pipeline of outbound fetches alive on Free? According to the docs, yes, with conditions.**
- "Pending I/O and open outbound connections prevent a Durable Object from being evicted." Each operation blocks eviction until it completes or 15 min after it starts. The limit is per operation, so a chain of calls extends life. Outbound `fetch()` was already protected; since compatibility date 2026-10-01, pending `waitUntil` promises and timers are too: https://developers.cloudflare.com/changelog/post/2026-10-01-pending-io-keep-alive/
- No connected client is needed for that (same changelog).
- An idle non-hibernatable object is evicted after about 70-140 s. Gaps between fetches are far shorter in this workload.
- The object cannot hibernate while a fetch is pending, so the whole run is billed as duration. [calc] 13,000 / 0.128 = about 101,500 object-seconds/day, so about 170 ten-minute runs/day. Parallel calls inside one object cost no extra duration.
- **50 subrequests per invocation** is the tighter limit. 40 calls plus retries is close to it. Each alarm is a separate invocation, so splitting the run into one alarm per stage gives a fresh budget. That reading follows from "per invocation"; I found no DO-specific statement [unconfirmed].
- Alarms: at-least-once, retried with exponential backoff from 2 s, up to 6 times, 15 min wall each: https://developers.cloudflare.com/durable-objects/api/alarms/ . A retry re-runs the handler, so each LLM result needs to be checkpointed to SQLite or it is re-spent. Catch errors and set a new alarm rather than relying on the 6 retries.
- Restarts still happen (deploys, runtime updates, host moves). In-flight work gets up to 30 s. Resume-from-checkpoint is required, not optional.
- WebSockets: the Hibernation API stops duration charges while idle, but only for server-side sockets and only when nothing else is pending. Incoming WS messages bill 20:1 as requests; outgoing are free: https://developers.cloudflare.com/durable-objects/best-practices/websockets/ . SSE from a DO keeps it active while streaming. Either way, a reconnecting browser can replay progress from SQLite.

### 1.4 Workflows (on Free)
Sources: https://developers.cloudflare.com/workflows/reference/limits/ , https://developers.cloudflare.com/workflows/reference/pricing/ [doc]

| Item | Free limit |
|---|---|
| CPU per step | **10 ms** |
| Wall clock per step | unlimited (default step timeout 10 min, configurable: https://developers.cloudflare.com/workflows/build/sleeping-and-retrying/ ) |
| Steps | 1,024 per instance; 3,000 per day |
| External subrequests | 50 per instance per the limits table ("per invocation" in the prose) [unconfirmed which] |
| Concurrent instances | 100 |
| Step result | 1 MiB non-stream |
| State | 100 MB per instance, 1 GB total, kept 3 days |
| Invocations | 100,000/day shared with Workers |

- Runs independently of the browser, with built-in retries and checkpoints. The browser polls status or a DO relays progress.
- [calc] 3,000 steps/day is about 75 runs of 40 steps.
- 10 ms CPU per step is enough to await an LLM and store its text, not to type-check or bundle. Large JSON parsing could exceed it.
- Over storage limit, instances throw. Behaviour at other daily caps is not stated on the pricing page.

### 1.5 Queues
Free: 10,000 operations/day (about 3 per message), 24 h retention: https://developers.cloudflare.com/queues/platform/pricing/ . Consumer wall clock 15 min, CPU "configurable to 5 minutes" with a 30 s default, but CPU follows the account plan's Workers limits, so Free is uncertain [unconfirmed]: https://developers.cloudflare.com/queues/platform/limits/ [doc]

### 1.6 KV
100,000 reads/day, **1,000 writes/day**, 1 write/s per key, 1 GB, 25 MiB values: https://developers.cloudflare.com/kv/platform/limits/ . Eventually consistent, "up to 60 seconds or more" to appear elsewhere: https://developers.cloudflare.com/kv/concepts/how-kv-works/ . Poor for live progress: 40 writes per run is about 25 runs/day. [doc][calc]

### 1.7 R2
10 GB-month, 1M Class A, 10M Class B per month, free egress; **usage beyond that is billed, not stopped**: https://developers.cloudflare.com/r2/pricing/ [doc]. Enabling R2 is widely reported to need a payment method; the pages I checked do not say [unconfirmed]. SQLite in a DO can hold a small codebase without R2.

### 1.8 Containers / Sandbox
Not on Free. The pricing table shows Free as "N/A"; included usage belongs to Workers Paid ($5/month): https://developers.cloudflare.com/containers/pricing/ . Sandbox SDK is priced on Containers: https://developers.cloudflare.com/sandbox/platform/pricing/ [doc]

### 1.9 Dynamic Workers / Worker Loader
"Dynamic Workers are currently only available on the Workers Paid plan": https://developers.cloudflare.com/dynamic-workers/pricing/ [doc]. So there is no free way on Cloudflare to execute generated code server-side.

## 2. Vercel Hobby

Sources: https://vercel.com/docs/plans/hobby , https://vercel.com/docs/functions/limitations , https://vercel.com/docs/functions/usage-and-pricing [doc]

| Item | Hobby limit |
|---|---|
| Function duration (fluid) | **300 s default and max**, streaming included; 504 on timeout |
| Memory / CPU | 2 GB / 1 vCPU |
| Active CPU | 4 CPU-hours/month (I/O wait excluded) |
| Provisioned memory | 360 GB-hours/month (I/O wait **included**; shared by concurrent requests on an instance) |
| Invocations | 1M/month |
| Request body / non-streamed response | 4.5 MB |
| File descriptors | 1,024 shared (no per-request subrequest cap stated) |
| Fast data transfer / origin transfer | 100 GB / 10 GB |

- At the cap: no billing. The deployment or team can be paused (`503 DEPLOYMENT_PAUSED`), usually for 30 days, and a paused team does not resume by itself: https://vercel.com/docs/functions/usage-and-pricing [doc]
- [calc] 180 instance-hours at 2 GB. An 8-minute run is about 0.27 GB-hours, so about 1,300 runs/month unshared.
- Disconnect: cancellation is opt-in (`supportsCancellation`, Node only). With it, the invocation can be terminated; without it the function is documented as not being cancelled, implicitly running to completion or timeout. `waitUntil` lasts only up to the function timeout: https://vercel.com/docs/functions/functions-api-reference [doc; the "keeps running" half is inference]
- WebSockets: on all plans under fluid compute, closed at max duration (300 s): https://vercel.com/docs/functions/websockets [doc]. Changelog entries mention both beta and GA [3p].
- **Non-commercial:** "You shall only use the Services under a Hobby plan for your personal or non-commercial use": https://vercel.com/legal/terms . "Never fair use" includes proxies, scrapers and crypto mining: https://vercel.com/docs/limits/fair-use-guidelines [doc]. A fixed-prompt LLM endpoint is not a general proxy; a pass-through that forwards arbitrary prompts to Gemini could be read as one.

### Vercel Workflow
https://vercel.com/docs/workflow/pricing [doc]
- Hobby: 50,000 events and 1 GB written per month. No data retention allowance.
- Run duration unlimited; each step bounded by the 300 s function limit. 25,000 events per run, 50 MB payload, durable streams for progress.
- Functions and Queues are metered separately (Queues Hobby: 1M operations/month, https://vercel.com/docs/queues/pricing ).
- [calc] about 3 events per step, so about 125 events per 40-step run and about 400 runs/month.

### Vercel Sandbox
https://vercel.com/docs/sandbox/pricing [doc]
- Hobby: 5 h Active CPU, 420 GB-hours, 5,000 creations, 20 GB transfer per month; 45 min session; 10 concurrent; up to 4 vCPU/8 GB.
- "You will not be charged"; creation pauses for 30 days after exceeding.
- This is the only free option found among Cloudflare and Vercel for actually installing, building and testing generated code. [calc] a 5-minute 4 GB session is 0.33 GB-hours, so about 1,200/month on memory; CPU-heavy builds hit the 5 h first.

### Blob and KV options
- Blob Hobby: 1 GB, 10,000 simple ops, 2,000 advanced ops (uploads), 10 GB transfer; over limit loses access for 30 days, no charge: https://vercel.com/docs/vercel-blob/usage-and-pricing [doc]. One zip per run is about 2,000 runs; one object per file is far fewer.
- KV: no first-party KV. Global Config gives 50,000 reads and only 250 writes/month (Hobby page). Redis comes through marketplace providers such as Upstash; I did not confirm its current free limits [unconfirmed].

## 3. Others

### Netlify Free
- Synchronous functions 60 s, background 15 min, scheduled 30 s, 1,024 MB, 6 MB buffered and 20 MB streamed payload: https://docs.netlify.com/build/functions/configuration/ [doc]
- Background functions are available on Free, return 202, cannot stream, retry twice on error (1 and 2 min later): https://docs.netlify.com/build/functions/background-functions/ . Progress needs polling plus storage, and they are unaffected by tab close.
- 300 credits/month **hard limit**: compute 10 per GB-hour, 15 per production deploy, 20 per GB bandwidth, 2 per 10k requests. At zero, all sites show "Site not available": https://docs.netlify.com/manage/accounts-and-billing/billing/billing-for-credit-based-plans/how-credits-work/ [doc]
- [calc] 8-minute background run at 1 GB is about 1.3 credits, so about 200 runs/month less deploys.
- Forum reports from 2026 describe stuck-pause bugs on Free [3p]: https://answers.netlify.com/

### Deno Deploy
- Free: 1M requests, 10 h active CPU, 150 GiB-hours, 20 GiB egress, KV 1 GiB: https://deno.com/deploy/pricing [doc]
- **"Deno Deploy will be sunset in April 2027"** (same page). Not worth building on.

### Render Free
https://render.com/docs/free [doc]
- 0.1 CPU, 512 MB, long-running process. 750 instance-hours/month.
- Spins down after 15 min without inbound HTTP or WebSocket traffic; about 1 min cold start. "Might restart a Free web service at any time". Filesystem is ephemeral.
- At the hour cap, services are suspended until next month. **Bandwidth overage is billed** if a payment method is on file, otherwise suspended.
- "Do not use them for production applications." No non-commercial clause on that page.
- A run continues after disconnect because it is an ordinary process, but an outbound-only pipeline with no inbound traffic for 15 min could be spun down. Per-request timeout not confirmed [unconfirmed].

### Fly.io
A Free plan was announced 2026-11-23: $5 of usage per month, "hobby app on a shared-cpu-1x Machine ... all month (with no sleeping!)", and "At $5, you move to Pay As You Go and keep running. Nothing gets shut off": https://fly.io/changelog/introducing-the-free-plan/ [doc]. **Over the allowance it bills**, so $0 is not guaranteed. Payment-method requirement not confirmed [unconfirmed]. Older third-party pages still describe only a short trial.

### Hugging Face Spaces
CPU Basic (2 vCPU, 16 GB) has no hourly price, but **creating a Docker or Gradio Space now requires a paid plan (PRO)**; only static Spaces are free (ZeroGPU Gradio excepted). Free hardware sleeps when unused: https://huggingface.co/docs/hub/spaces-overview [doc]. Ruled out for a free server.

## 4. Parsing and type-checking inside a Worker

Platform facts [doc]:
- `eval`, `new Function`, `WebAssembly.compile` are not allowed: https://developers.cloudflare.com/workers/runtime-apis/web-standards/ . Wasm must be a pre-compiled module in the bundle: https://developers.cloudflare.com/workers/runtime-apis/webassembly/ . No threads or Web Workers. Generated code cannot be executed in the Worker.
- CPU: 10 ms (Workers and Workflows Free); possibly 30 s in a DO (section 1.3 caveat). Memory 128 MB.

Sizes and timings [local, Node 26 on this Mac, TypeScript 5.x, 10 small generated files, about 15.6k characters in total; not Cloudflare hardware]:

| Operation | CPU | Note |
|---|---|---|
| `typescript.js` size | - | 9.1 MB |
| `esbuild.wasm` size | - | 14.0 MB; fits the 64 MiB cap |
| Load TypeScript | about 130 ms | must fit the 1 s startup budget |
| Parse 10 files (`createSourceFile`, after warm-up) | about 10 ms | |
| `transpileModule` 10 files (cold) | about 140 ms | |
| Full type check, es2022+dom libs (cold) | about **1,200 ms** | heap +98 MB, process RSS 273 MB |

Inference (not tested on Cloudflare):
- 10 ms Free Workers/Workflows: type check and transpile will fail. Parsing one very small file might pass.
- DO, if 30 s applies: transpile and syntax check are comfortable. A full type check has the CPU but is risky on 128 MB, and needs the lib `.d.ts` files supplied through a virtual file system.
- esbuild-wasm was not benchmarked for CPU; its Go runtime adds heap overhead inside the same 128 MB.
- The browser has none of these limits: it can run TypeScript or esbuild-wasm and render the preview in a sandboxed iframe at no server cost.

## 5. Browser-driven pipeline with a server LLM proxy

The browser holds the state machine; each step is one request to a small endpoint that adds the key and streams Gemini back.

| | Browser drives | Server drives (DO or Workflow) |
|---|---|---|
| Server limits per call | 1 subrequest, little CPU if the body is piped through | shared budgets across the run |
| Tab closed, laptop asleep, network drop | run stops; resumes only if the browser checkpoints (localStorage/IndexedDB) | run continues; reattach and replay |
| Progress streaming | trivial, it is local | needs SSE/WebSocket/polling and stored events |
| Parsing, type check, bundling, zip, preview | in the browser, no CPU cap | constrained or impossible on Free |
| Programmatic rules (gates, retry counts) | run client-side and can be bypassed or edited | enforced server-side |
| Abuse | endpoint accepts whatever the client sends unless it builds prompts itself; drains the Gemini quota | only "start a run" is exposed |
| Storage | none needed | DO SQLite or Workflow state |

Per platform for the proxy:
- Cloudflare Workers Free: no wall limit while connected, so 120 s calls are fine. 100k requests/day. Pipe the stream; parsing large responses in the Worker risks the 10 ms.
- Vercel: each call fits inside 300 s. Memory is billed while waiting: [calc] 30 sequential 60 s calls at 2 GB is 1 GB-hour, about 360 runs/month; overlapping calls on one instance cost less.
- Netlify: the 60 s synchronous limit is shorter than the 120 s worst case [doc]; whether streaming extends it I did not confirm.

A hybrid also works: a DO or Workflow drives the LLM calls, and the browser does the CPU work (check, bundle, preview) and reports results back. That loses progress of the check stages if the tab closes.

## 6. Cross-cutting risk: Gemini from Cloudflare egress
Developers report `400 User location is not supported` from Gemini when calling from Workers while the same key works locally: https://discuss.ai.google.dev/t/gemini-api-returns-http-400-user-location-is-not-supported-when-called-from-cloudflare-workers/203331 and https://discuss.ai.google.dev/t/gemini-api-location-error-400-when-called-from-cloudflare-workers/188368 [3p]. The cause is probably the egress colo or IP; no official confirmation, and I found nothing specific to Durable Objects. Similar reports exist for ordinary VPS IPs. Test a real call from the chosen platform early; a DO location hint or a different egress region are possible mitigations [unconfirmed].

## Facts that matter for this workload

1. Waiting on the LLM costs no CPU on Cloudflare or Vercel. It does cost duration (DO GB-s) and provisioned memory (Vercel).
2. Vercel Hobby functions stop at 300 s. A run of several minutes must be split (Workflow, or browser-driven calls).
3. Cloudflare DO keeps a pipeline alive through pending fetches, up to 15 min per operation, with no client attached; about 170 ten-minute runs/day fit the free duration allowance. It can still be restarted, so checkpoint every result.
4. On Cloudflare Free, 50 external subrequests per invocation is close to 40 calls plus retries. Workflows Free allows 10 ms CPU per step and 3,000 steps/day.
5. Whether a free DO really gets 30 s CPU is ambiguous in the docs. Test before relying on it.
6. Server-side execution of generated code: Cloudflare's options (Containers, Sandbox, Dynamic Workers) are paid only. Vercel Sandbox is free on Hobby within quota.
7. Full TypeScript type checking took about 1.2 s CPU and near-100 MB heap locally for a tiny project: a poor fit for a Worker, a natural fit for the browser or a sandbox.
8. Hard stop versus billing: Cloudflare Workers/DO Free, Vercel Hobby and Netlify Free stop. R2, Fly and Render bandwidth can bill.
9. Vercel Hobby is restricted to personal or non-commercial use. I found no such clause for Cloudflare.
10. Deno Deploy sunsets April 2027; Hugging Face Docker/Gradio Spaces need PRO.
11. Gemini location errors from Cloudflare are a reported risk that one early live call would expose.

### Open items to test before committing
- DO CPU limit on a Free account; subrequest reset across alarms.
- Gemini call from the chosen platform and region.
- Behaviour of a 10-minute run across a redeploy.
- Real CPU and memory of whatever checker is chosen, on the target runtime.
