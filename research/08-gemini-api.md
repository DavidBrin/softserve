# The Gemini API as of 2026-12-22 (research for softserve)

Method: web reading only. No API key used, no API calls made. Pages were read through a summarising fetch tool, so re-check exact strings (field names, error text) against the live page or a real call before relying on them.

Labels: **[official]** = Google docs/blog; **[user]** = third-party or forum report; **[unconfirmed]** = could not verify; **[prior]** = my background knowledge, not re-checked today.

Note: `ai.google.dev/gemini-api/docs/*` now 301-redirects to `aistudio.google.com/docs/*`.

## 0. What matters for the design

1. The free tier is limited by **requests per day**, not tokens. The best model reports say about **20 RPD per Flash-class model**, about 500 RPD for Flash-Lite, about 14,400 RPD for Gemma 4 (but only 16K TPM). [user]
2. Limits are **per project, not per key** [official], and are tracked per model (quota id `...PerProjectPerModel-FreeTier`) [user]. A pipeline should therefore route roles to different models and treat each model's daily quota as a separate bucket.
3. The strongest free models are `gemini-helium`, `gemini-4-hydrogen`, `gemini-3.8-flash`, `gemini-3.6-flash`. Carbon, Neon and 3.1 Pro have no free tier. [official]
4. The **Interactions API** (`POST /v1beta/interactions`) is now the recommended interface; `generateContent` is "legacy but fully supported". [official]
5. Calls from Cloudflare Workers have a **real, current, unresolved location-block problem**. [user]
6. Terms: a public app offered to users in the **EEA, Switzerland or UK must use Paid Services**. [official]

## 1. Models

Sources: [models](https://aistudio.google.com/docs/models), [pricing](https://aistudio.google.com/docs/pricing), [deprecations](https://aistudio.google.com/docs/deprecations), [changelog](https://aistudio.google.com/docs/changelog). All [official].

| Model id | For | Released | Free tier | Paid $/1M in / out | Status |
|---|---|---|---|---|---|
| `gemini-4-carbon` | Strongest reasoning, complex engineering, agents | 10 Nov 2026 | No | 4 / 20 | GA |
| `gemini-4-neon` | Frontier intelligence, faster | 18 Nov 2026 | No | 3 / 15 | GA |
| `gemini-helium` | High volume, parallel subagents, everyday tasks | 18 Dec 2026 | **Yes** | 1.50 / 7.50 | GA, newest |
| `gemini-4-hydrogen` | Everyday coding and agentic workflows | 12 Nov 2026 | **Yes** | 1.50 / 7.50 | GA |
| `gemini-4-argon` | Former frontier model | 13 Oct 2026 | No | n/a | Deprecated 15 Dec; routes to Carbon for existing projects |
| `gemini-3.8-flash` | Long-horizon software engineering, agents | 2 Sep 2026 | **Yes** | 0.75 / 3.75 to 31 Dec, then 1.50 / 7.50 | Stable |
| `gemini-3.7-flash` | (old) | 13 Aug 2026 | n/a | n/a | Auto-routed to 3.8 Flash |
| `gemini-3.6-flash` | Balanced previous Flash | 21 Jul 2026 | **Yes** | same as 3.8 Flash | Stable |
| `gemini-3.5-flash` | (old) | 19 May 2026 | n/a | n/a | Auto-routed to 3.6 Flash |
| `gemini-3.5-flash-lite` | Cheap high-volume agentic tasks, data processing | 21 Jul 2026 | **Yes** | 0.30 / 2.50 | Stable |
| `gemini-3.1-flash-lite` | Same, older | 7 May 2026 | **Yes** | 0.25 / 1.50 | Shutdown 7 May 2027 |
| `gemini-3-flash-preview` | Older preview | Dec 2025 | Yes | n/a | Preview |
| `gemini-3.1-pro-preview` | Older Pro preview | Feb 2026 | **No** | n/a | Preview |
| `gemini-2.5-pro`, `gemini-2.5-flash` | Old | 2025 | n/a | n/a | Since 1 Dec 2026 route to 3.8 Flash / 3.5 Flash-Lite |
| `gemini-2.5-flash-lite` | Budget | Jul 2025 | Yes | n/a | No shutdown date; 2.5 access limited to previous users since 18 Sep |
| `gemma-4-31b-it`, `gemma-4-26b-a4b-it` | Open models | 2026 | **Yes, free only** (no paid tier) | free | Hosted |

A brand-new project may not be able to use any 2.5 model ([changelog, 18 Sep](https://aistudio.google.com/docs/changelog)). Do not build on 2.5.

Appearing in the models list does not mean a free project can call it (Carbon, Neon, 3.1 Pro).

## 2. Free-tier limits

### Official
- "Rate limits are applied per project, not per API key." RPD resets at **midnight Pacific** (08:00 UTC in December [prior]). Source: [rate limits](https://aistudio.google.com/docs/rate-limits).
- Google **no longer publishes** free RPM/TPM/RPD for text models. See your own numbers in the AI Studio rate-limit dashboard (aistudio.google.com/rate-limit). Stated limits are not guaranteed. Same source.
- The only free numbers printed are for Live, Transcribe and Decision models (e.g. Decision 1/2: 200 RPM, 50K TPM, 10K RPD). Same source.
- Interactions storage: free tier keeps interactions 1 day; `store=false` disables it ([interactions](https://aistudio.google.com/docs/interactions)).

### User reports (console readings)

| Model | RPM | TPM | RPD | Evidence |
|---|---|---|---|---|
| `gemini-3.8-flash` | 5 | 250K | 20 | [PR, 20-21 Dec](https://github.com/abhijith2599/ai-incident-copilot/pull/8), [issue, 20 Dec](https://github.com/asmahood/sous/issues/352), [forum, 30 Nov](https://discuss.ai.google.dev/t/gemini-3-8-flash-api-consistently-returns-503-unavailable-despite-available-quota/207507). **Fairly confident** |
| `gemini-3.5-flash-lite` | 15 | 250K | 500 | same PR and issue. **Fairly confident** |
| `gemini-3.1-flash-lite` | 15 | 250K | 500 | same |
| `gemma-4-31b-it` / `26b` | 30 | 16K | 14,400 | same PR; [aggregator, 18 Nov](https://freeinference.dev/providers/google-ai-studio--gemini-api/) |
| `gemini-helium` | ? | ? | ? | **No figure found anywhere.** Released 4 days ago. [apidog](https://apidog.com/blog/gemini-helium-free/) confirms none is published |
| `gemini-4-hydrogen` | 5? | 250K? | 20? | A single third-party figure surfaced in search, with its own note that it is an example, not a published limit; source page not identified. **[unconfirmed]** |
| `gemini-3.6-flash`, `3-flash-preview` | ? | ? | ? | **[unconfirmed]**; assume like 3.8 Flash |

Plan for 20 RPD on Helium/Hydrogen until the orchestrator reads the console.

Older blog figures (10-15 RPM, 250-1,500 RPD) are stale. A forum [benchmark](https://discuss.ai.google.dev/t/benchmark-diy-meter-measured-ai-studio-daily-token-limits-free-vs-ultra-and-why-ai-studio-needs-the-gemini-apps-usage-limits-ui/210752) (6-7 Dec) measured about 4-6.6M tokens/day on free Hydrogen and 3.8 Flash in **AI Studio chat**, which is probably a different quota from the API. Do not budget from it.

**Gemma 4 caveat:** 16K TPM must cover input plus output of a call. The PR author budgets 12K in / 2K out. Good for small classification or review steps, poor for whole-file code generation. [user]

## 3. Coding quality

[official, vendor-run] from the [Helium announcement](https://blog.google/innovation-and-ai/models-and-research/gemini-models/introducing-gemini-helium/):
- Helium vs Hydrogen: SWE-sweep 9.1% vs 5.3% (18.9% vs 13.5% with parallel subagents); Arena Code WebDev 1,755 vs 1,699; Artificial Analysis index 55 vs 50 (at xhigh).
- Over 40% fewer output tokens than Hydrogen at default thinking; fewer unrequested actions and fabricated claims; makes targeted edits.
- Terminal-Bench 4.1 (search summary of the same table): Helium 60.0%, Hydrogen 59.7% ([officechai](https://officechai.com/ai/gemini-helium-benchmarks/)). [user relay]

No independent verification found. No current coding numbers found for 3.8 Flash, Flash-Lite or Gemma 4. Order for code generation: Helium, then Hydrogen, then 3.8 Flash, then 3.6 Flash, then Flash-Lite. The last three rankings are my judgement.

## 4. Context and output caps

| Model | Context | Max output | Source |
|---|---|---|---|
| Helium | 1,048,576 (shared in+out) | 65,536 default, up to 1M | [page](https://aistudio.google.com/docs/models/gemini-helium) |
| Hydrogen | 1,048,576 (shared) | 65,536 default, up to 1M "long decode" | [page](https://aistudio.google.com/docs/models/gemini-4-hydrogen) |
| 3.8 Flash | 1,048,576 in | 65,536 | [page](https://aistudio.google.com/docs/models/gemini-3.8-flash) |
| Carbon, Neon | 1M | 64K / 1M | [models](https://aistudio.google.com/docs/models) |

On the free tier the 250K TPM figure, not the context window, is the practical ceiling per request. [user-derived]

## 5. Thinking controls

[official] [thinking](https://aistudio.google.com/docs/thinking), [what's new 3.8](https://aistudio.google.com/docs/whats-new-gemini-3.8).

| Model | Default | Levels |
|---|---|---|
| Helium | high | minimal, low, medium, high, xhigh |
| Hydrogen | high | low, medium, high, xhigh |
| Carbon | medium | low, medium, high |
| Neon | high | low, medium, high, xhigh |
| 3.8 Flash | medium | low, medium, high (`minimal` errors) |
| 3.6 Flash | medium | minimal, low, medium, high |
| 3.5 / 3.1 Flash-Lite | minimal | minimal, low, medium, high |
| 2.5 Flash-Lite | off | low, medium, high |
| Gemma 4 | n/a | `high` on, `minimal` off ([Gemma docs](https://gemma.ai/deployment/gemini-api/)) |

- Interactions: `generation_config.thinking_level`, `thinking_summaries: "auto"|"none"`. generateContent: `generationConfig.thinkingConfig.{thinkingLevel, includeThoughts, thinkingBudget}` ([reference](https://aistudio.google.com/api-reference/generate-content)). Use levels, not budgets, on Gemini 3+.
- No full off switch on most models.
- Thought tokens are billed as output and **count against `max_output_tokens`**. Hitting the cap while thinking gives status `incomplete`, possibly empty output. Lower the level rather than setting a small cap.
- Cost example from the docs: 90 output tokens plus 245 thought tokens ([streaming](https://aistudio.google.com/docs/streaming)). No per-level token figures are published.
- `temperature`, `top_p`, `top_k` are deprecated on 3.5+ and all Gemini 4; `top_k` returns 400 on Interactions ([text generation](https://aistudio.google.com/docs/text-generation)). Do not send them. `candidate_count` and prefilled model turns are also gone.

## 6. Structured output

[official] [structured output](https://aistudio.google.com/docs/structured-output).
- Interactions: `response_format: {type: "text", mime_type: "application/json", schema: {...}}`.
- generateContent: `responseMimeType` + `responseJsonSchema`, or `responseFormat.text.{mimeType, schema}` ([reference](https://aistudio.google.com/api-reference/generate-content)). The reference page was unclear; test it.
- Supported: basic types and `null`, `properties`, `required`, `additionalProperties`, `enum`, `format`, `minimum`, `maximum`, `items`, `prefixItems`, `minItems`, `maxItems`, `anyOf` (only without a sibling `type`), `title`, `description`.
- **Silently not enforced:** `minLength`, `maxLength`, `minProperties`, `maxProperties`, `uniqueItems`, `contains`; `allOf` ignored. Validate in code.
- Large or deeply nested schemas can give 400 `INVALID_ARGUMENT`.
- Streaming gives partial JSON strings to concatenate.
- Structured output combined with tools is preview, Gemini 3 and 4 only.

Failure reports:
- Repetition loops until max tokens leaving unparseable JSON ([forum, Jul 2026, Vertex, 3.5 Flash](https://discuss.ai.google.dev/t/structured-output-repetition-loop-inside-a-json-number-literal-runs-to-max-tokens-flash-vertex/175138.md)). [user]
- Unterminated strings on long outputs ([forum, 2.5 era](https://discuss.ai.google.dev/t/unterminated-string-for-long-outputs/98316)). [user]
- Official looping advice: repeated newlines in structured output, replace `\u` escapes with UTF-8 and state allowed escapes; repeated text, make all fields required and do not restate field order in the prompt ([troubleshooting](https://aistudio.google.com/docs/troubleshooting)).

Recommendation (judgement, no 2026 source measures this): use JSON schema only for plans, reviews and verdicts. Return **source code as delimited plain text** (one file per call, or explicit file markers), which avoids escaping overhead and lets truncated output be detected and partly salvaged.

## 7. Streaming

### Interactions (official, [streaming](https://aistudio.google.com/docs/streaming))
`"stream": true`. SSE with `event:` and `data:` lines:
`interaction.created` -> `interaction.status_update` -> per step `step.start`, `step.delta`, `step.stop` -> `interaction.completed` (carries `usage`) -> `done` / `data: [DONE]`.

```
event: step.delta
data: {"index":1,"delta":{"text":"...","type":"text"},"event_type":"step.delta"}
```
Step types include `thought` and `model_output`; text is in the delta of `model_output` steps, so filter by the step's type. Errors arrive as an `error` event with `code` and `message`. Ignore unknown event types. Docs examples send header `Api-Revision: 2026-05-20`.

### generateContent (legacy)
`POST /v1beta/models/{model}:streamGenerateContent?alt=sse`; each `data:` is a partial `GenerateContentResponse` ([endpoint](https://aistudio.google.com/api-reference/generate-content); `alt=sse` is [prior] plus third-party examples).

## 8. Function calling

[official] [function calling](https://aistudio.google.com/docs/function-calling).
- Declare `{type:"function", name, description, parameters}`; model returns a `function_call` step; you return `function_result`.
- `generation_config.tool_choice`: `auto`, `any`, `none`, `validated`.
- Parallel and compositional calls supported. Keep to 10-20 active tools. Top-level parameters must be `type: object`.
- Tools, `system_instruction` and `generation_config` must be re-sent every turn.
- With `store=false`, resend the full history including `thought` steps with signatures unchanged.
- On generateContent, `FunctionResponse` needs `call_id` and `name` for 3.8+.

For softserve, fixed programmatic stages with no tool loop use fewer requests (each tool round trip is another request against RPD).

## 9. Built-in code execution

[official] [code execution](https://aistudio.google.com/docs/code-execution), [pricing](https://aistudio.google.com/docs/pricing).
- `tools: [{"type":"code_execution"}]`. **Python only.** 30 s per run; model may retry up to 5 times. No installing libraries (numpy, pandas, matplotlib, scipy, sklearn, sympy, pillow and similar are present). Small inline file input/output.
- **Free on the free tier**; paid tier bills only tokens.
- Steps: `code_execution_call`, `code_execution_result`, `model_output`.
- Use: a free extra check for generated Python. It cannot run JavaScript/HTML, so it is not a test runner for web output. Whether it has network or pytest is not stated.

## 10. Context caching

[official] [caching](https://aistudio.google.com/docs/caching).
- Implicit caching on by default; minimum 4,096 input tokens for Gemini 4 and 3.8/3.6 Flash. Explicit caches only on Gemini 3 and 2.5 via generateContent, not Gemini 4.
- Pricing page shows free-tier caching "free of charge" for Helium, Hydrogen, 3.8/3.6 Flash, Gemma; "not available" for Flash-Lite.
- Caching saves money, not requests, so it barely matters here. From 12 Jan 2027 Gemini 4 cache writes cost 1.25x (paid).

## 11. Finish states, truncation, errors

- Interactions `status`: `in_progress`, `requires_action`, `completed`, `failed`, `cancelled`, `incomplete` (e.g. max tokens), `requires_continuation` (send `continuation_token`). There is no separate finish-reason field; see also `errors[]` ([reference](https://aistudio.google.com/api-reference/interactions)). [official]
- generateContent `finishReason`: `STOP`, `MAX_TOKENS`, `SAFETY`, `RECITATION`, `LANGUAGE`, `OTHER`, `BLOCKLIST`, `PROHIBITED_CONTENT`, `SPII`, `MALFORMED_FUNCTION_CALL`, `MALFORMED_RESPONSE`, `UNEXPECTED_TOOL_CALL`, `TOO_MANY_TOOL_CALLS`, `MISSING_THOUGHT_SIGNATURE` and others ([reference](https://aistudio.google.com/api-reference/generate-content)). [official]
- Error codes ([api errors](https://aistudio.google.com/docs/api-errors)): 400 `invalid_request`/`failed_precondition`; 401; 403; 404 `model_not_found`; 429 `rate_limit_exceeded` / `quota_exceeded` (daily) / `too_many_requests`; 500; 503 `service_unavailable`; 504. Body: `{"error":{"code":"<snake_case>","message":"..."}}`.
- Older/generateContent shape: `error.status: "RESOURCE_EXHAUSTED"` with `details[]` containing `QuotaFailure` (quota id) and `RetryInfo.retryDelay` (e.g. "31s"). `retryDelay` is misleading when the **daily** quota is gone ([forum](https://discuss.ai.google.dev/t/429-errors-despite-waiting-after-retrydelay/96899)). [user] No official sample body; parse both shapes.
- Official retry: exponential backoff 1s, 2s, 4s, 8s with jitter, bounded; retry 429, 408, 5xx only; never 400/402/403 ([troubleshooting](https://aistudio.google.com/docs/troubleshooting)).
- **503 "This model is currently experiencing high demand"** hits free 3.8 Flash even with quota left; staff say temporary overload ([forum, 30 Nov-3 Dec](https://discuss.ai.google.dev/t/gemini-3-8-flash-api-consistently-returns-503-unavailable-despite-available-quota/207507)). [user] Some guides say failed requests still count against RPD [unconfirmed].

Policy suggestion: on `quota_exceeded` or a daily quota id, mark the model exhausted until midnight Pacific and fall to the next; on 503, retry at most twice, then switch model.

## 12. Data use, regions, public demo

[terms, effective 23 Mar 2026](https://aistudio.google.com/docs/terms) [official]:
- Unpaid: content used to improve products; **human reviewers may read** input and output; do not submit sensitive or personal information.
- Users of the API must be 18+. Intended for developers for professional or business purposes, "not for consumer use".
- **EEA, Switzerland, UK:** "You may use only Paid Services when making API Clients available to users." A public free-tier demo open to those visitors is outside the terms.
- No use for clinical or medical advice, or to build competing models.

Suggested for the site: a one-line notice that prompts go to Google's free tier and may be read and used for training. The EEA/UK/CH point is the owner's call (geo-block, or accept it for a hobby demo).

[Available regions](https://aistudio.google.com/docs/available-regions) includes the US, UK, EEA and most of the world.

## 13. Keys: "AQ." vs "AIza"

- [official] [API keys](https://aistudio.google.com/docs/api-key): **standard keys** and **auth keys** (bound to a service account, restricted to the Gemini API by default). New AI Studio keys default to auth keys since 28 May 2026. **Unrestricted standard keys are rejected**; dormant unrestricted keys blocked since 7 May 2026. No end date given for restricted standard keys. Send `x-goog-api-key`. A new auth key can take a minute to work (401 until then).
- The docs do not name prefixes. That `AQ.` = auth key and `AIza` = standard key is [user] ([forum](https://discuss.ai.google.dev/t/account-restricted-to-aq-prefix-keys-requesting-aiza-restoration/170928)).
- Many reports of `401 ACCESS_TOKEN_TYPE_UNSUPPORTED` with `AQ.` keys ([forum](https://discuss.ai.google.dev/t/subject-gemini-api-authentication-failure-http-401-access-token-type-unsupported-with-aq-format-api-keys/204569)). Use the header, never `Authorization: Bearer`; do not validate the key with an `AIza` regex.

## 14. Cloudflare Workers and Vercel egress

- **Cloudflare:** repeated reports of `400 "User location is not supported for the API use"` from Workers, because Google judges the egress IP, not the user ([forum, 21 Nov-8 Dec](https://discuss.ai.google.dev/t/gemini-api-returns-http-400-user-location-is-not-supported-when-called-from-cloudflare-workers/203331), [earlier](https://discuss.ai.google.dev/t/gemini-api-location-error-400-when-called-from-cloudflare-workers/188368), [AI Gateway issue](https://github.com/cloudflare/ai/issues/673)). Intermittent; no official fix; Smart Placement did not help one reporter. [user]
- Mitigation: `"placement": {"region": "aws:us-east-1"}` in wrangler config ([Cloudflare docs](https://developers.cloudflare.com/workers/configuration/placement/)), as used in this [PR](https://github.com/najibjuraimi-glitch/piecebook/pull/41). It applies to the default `fetch()` handler only (not Durable Object RPC, named entrypoints or cron). Free-plan availability not stated; verify with the `cf-placement` response header.
- **Vercel:** no Vercel-specific reports found. Pinning a function to a US region (`iad1`, the usual default [prior]) should avoid the problem; [unconfirmed], so test from the deployed function.
- Recommendation: run the model-calling code on Vercel in a US region, or on Cloudflare with region placement and an early smoke test.

## 15. Open items for the orchestrator

1. Read the AI Studio rate-limit dashboard for Helium, Hydrogen, 3.8, 3.6 Flash. This decides the pipeline's request budget.
2. Call each intended model once; confirm the free project can reach Helium on the chosen endpoint (generateContent support for Helium not explicitly confirmed).
3. Capture one real 429 body.
4. Smoke-test from the deployed host for the location error.
