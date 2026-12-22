# Executing, testing and previewing generated code for free

Research date: 2026-12-22. Scope: a $0 demo with no server-side sandbox.

**Confidence labels**
- **[doc]**: stated in the linked source.
- **[measured]**: I checked it with curl on 2026-12-22. Bytes were discarded and nothing was run.
- **[inference]**: my reasoning from the sources.
- **[unconfirmed]**: from memory or weak sources. Test it before relying on it.

No code was executed, so no in-browser behaviour here has been tested. Most pages were read through a summarising fetch tool. Re-check exact wording before quoting it, especially licence text.

## 1. Sizes, versions and licences

Sizes are from `cdn.jsdelivr.net/npm/<package>/<file>` with and without Brotli [measured]. Versions and licences are from `registry.npmjs.org/<package>/latest` [measured]. "At 10 Mbps" is arithmetic on the Brotli size (transfer only). I did not measure compile or boot time.

| Component | Version | Licence | Files | Raw | Brotli | At 10 Mbps |
|---|---|---|---|---|---|---|
| esbuild-wasm | 0.28.2 | MIT | esbuild.wasm + browser.min.js | 14.0 MB | 3.08 MB | ~2.5 s |
| @babel/standalone | 8.1.9 | MIT | babel.min.js | 2.29 MB | 376 KB | ~0.3 s |
| TypeScript 6 | 6.0.3 | Apache-2.0 | lib/typescript.js (lib.d.ts files extra) | 9.14 MB | 1.15 MB | ~0.9 s |
| Pyodide | 314.0.8 | MPL-2.0 | mjs, asm.mjs, wasm, stdlib zip, lock | 13.5 MB | 5.9 MB | ~4.7 s |
| QuickJS (release-sync wasm) | 0.32.0 | MIT | .wasm (JS glue extra) | 503 KB | 199 KB | ~0.2 s |
| fflate | 0.8.4 | MIT | +esm (full) | 34 KB | 12 KB | negligible |
| JSZip | 3.10.2 | MIT or GPL-3.0 | jszip.min.js | 98 KB | 25 KB | negligible |
| client-zip | 2.6.0 | MIT | +esm | 8 KB | 3 KB | negligible |
| @xterm/xterm | 6.0.0 | MIT | lib/xterm.js (CSS extra) | 489 KB | 99 KB | ~0.1 s |

TypeScript trap: `latest` on npm is 7.1.2, but `typescript@7/lib/typescript.js` returns 404. The unversioned CDN URL silently served 6.0.3 [measured]. Pin the major version. The wiki says 7.1 has a different API ([source](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API)) [doc].

Cloudflare Pages Free caps each asset at 25 MiB, with 20,000 files and 500 builds a month ([source](https://developers.cloudflare.com/pages/platform/limits/)) [doc]. All the files above fit if self-hosted [inference].

## 2. Sandboxed iframe (srcdoc or blob URL)

**Isolation**
- `sandbox` without `allow-same-origin` gives the frame an opaque origin that fails all same-origin checks ([MDN iframe](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)) [doc].
- Combining `allow-scripts` and `allow-same-origin` on same-origin content lets the frame remove its own sandbox attribute, so it is no better than no sandbox ([MDN iframe](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)) [doc]. srcdoc and parent-created blob documents take the parent's origin when allowed to, so this applies to them [inference]. Generated code could then read the parent's localStorage, including any API key kept there.
- MDN also warns that sandboxing does not help if the content can be opened outside the frame ([source](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)) [doc]. Do not offer "open preview in new tab" with a blob URL [inference].
- The CSP `sandbox` directive cannot be set through `<meta>`, only by HTTP header ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox)) [doc].

**Storage in opaque origins**
- Reading `window.localStorage` throws `SecurityError` when the origin is not a scheme/host/port tuple ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/localStorage)) [doc]. The CSP sandbox page says an opaque origin cannot access localStorage or `document.cookie` ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox)) [doc].
- Many generated to-do style apps use localStorage and would crash in preview [inference]. A common fix is an injected in-memory shim defined on `window` before user code, using `Object.defineProperty` [unconfirmed]. The alternative is to prompt the model to wrap storage in try/catch.

**Network blocking with CSP**
- A srcdoc document gets a clone of the parent's policy container, which includes CSP. blob documents clone the creator's ([HTML spec](https://html.spec.whatwg.org/multipage/browsers.html)) [doc]. Consequences [inference]: a strict CSP on the host page also applies to the preview (inline scripts may be blocked), and a `<meta>` CSP inside the srcdoc can only tighten it.
- Sketch for the injected head, first in the document [unconfirmed, test it]:
  `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline' data: blob: https://esm.sh; style-src 'unsafe-inline'; img-src data: blob:; connect-src 'none'; form-action 'none'">`
- Gaps:
  - `navigate-to` was removed from CSP and never shipped ([PR](https://github.com/w3c/webappsec-csp/pull/564)). A frame can therefore probably still navigate itself to a URL carrying data [inference].
  - The CSP `webrtc` directive is reported as unimplemented by browsers ([secondary](https://centralcsp.com/en/docs/web-security/policies/content-security-policy/directives/webrtc)) [unconfirmed].
  - Firefox has had bugs in CSP handling for sandboxed or srcdoc frames ([1305076](https://bugzilla.mozilla.org/show_bug.cgi?id=1305076), [1803475](https://bugzilla.mozilla.org/show_bug.cgi?id=1803475)).
  - So CSP here is a guard against accidental calls, not a hard boundary [inference].
- Allowing `https://esm.sh` in `script-src` also leaves a channel, since a module URL can carry data [inference].

**Infinite loops**
- Since Chrome 127, desktop Chromium puts sandboxed documents without `allow-same-origin` in a separate process from the parent. On Android this happens only under Partial Site Isolation ([Chromium process model](https://chromium.googlesource.com/chromium/src/+/main/docs/process_model_and_site_isolation.md)) [doc].
- So on desktop Chromium the parent should stay responsive and can remove the iframe after a heartbeat timeout [inference]. In Firefox, Safari and many Android cases a loop may freeze the whole tab [unconfirmed].
- Options: run pure logic in a Worker, which can be terminated; or instrument loops with an iteration or time guard at transform time (a Babel plugin or similar, as playgrounds do) [unconfirmed as to prior art].
- The frame can share a process with other sandboxed frames of the same page ([secondary](https://www.assistant-ui.com/safe-content-frame/docs/how-it-works)), so keep test frames and the visible preview from depending on each other [unconfirmed].

**What it can do**
- Languages: HTML, CSS, JavaScript natively; TS and JSX after a transform.
- No special headers. No cost.
- Unit tests: yes, by injecting a small `test()`/`expect()` harness that posts JSON to the parent.

## 3. postMessage: errors, console, DOM smoke tests

- To send to an opaque-origin frame, `targetOrigin` must be `"*"`. The receiver should check `event.source` against the known `contentWindow`, and validate the data shape ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Window/postMessage)) [doc].
- Messages from the frame carry `event.origin === "null"`, which any opaque sender shares, so it is not identity [unconfirmed string value; the MDN page does not state it].

Harness pattern, injected as a classic script before any module [unconfirmed, standard browser APIs]:
1. Wrap `console.log/info/warn/error` and post `{type:'console', level, args}`. Stringify safely (cycles, DOM nodes, functions) and cap the count and length.
2. Add `window.addEventListener('error', fn, true)` in capture phase so failed script and resource loads are seen too. Add `unhandledrejection`. Listen for `securitypolicyviolation` to report blocked requests.
3. Post `ready` after `load` plus a short settle delay. The parent starts a timeout; no `ready` means hang, syntax error or failed import.
4. Stub `alert`, `confirm` and `prompt`. Without `allow-modals` they do not show ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)), and a stub lets tests script the answers.
5. DOM smoke tests run inside the frame: the parent sends a JSON list of steps (`exists`, `text`, `click`, `type`, `waitFor`), the harness runs them with `querySelector`, `element.click()` and dispatched `input` events, and returns `{name, ok, error}[]`. The parent cannot touch the opaque frame's DOM directly.
- Without `allow-forms`, form submission does nothing ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/sandbox)) [doc]. It may also stop `submit` handlers from firing [unconfirmed]. Consider `allow-forms` with `form-action 'none'`.
- Synthetic events are not trusted events, so APIs that need a user gesture will not work in tests [unconfirmed].
- Generated code runs in the same realm as the harness and could fake results. That is acceptable for a demo [inference].

## 4. Multi-file ES module projects in srcdoc

Why it breaks: a srcdoc document's relative URLs resolve against the embedding page's URL ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/iframe)), where the virtual files do not exist. `data:` modules cannot use relative imports ([MDN import](https://developer.mozilla.org/en-US/docs/Web/JavaScript/Reference/Statements/import)) [doc]; blob modules have the same limit [unconfirmed, URL-spec behaviour].

Blob trap: blob URLs can only be fetched from environments whose storage key matches the creator's ([MDN blob](https://developer.mozilla.org/en-US/docs/Web/URI/Reference/Schemes/blob)) [doc]. An opaque-origin frame therefore should not be able to load module blobs made by the parent [inference]. Create blobs inside the frame, or use data URLs.

| Approach | How | Trade-off |
|---|---|---|
| A. Bundle with esbuild-wasm | In the parent: virtual-FS plugin (`onResolve`/`onLoad`), output one script, inline it in srcdoc | Handles TS/JSX/CSS/JSON and cycles, gives syntax and resolution errors as data. 3 MB download. Inline source maps needed for useful line numbers |
| B. Import map + data URLs | Rewrite each relative specifier to a bare key such as `app/util.js`, map keys to `data:text/javascript,...` URLs | No bundler. Needs a reliable import scanner (es-module-lexer or similar). Plain JS only unless transformed first. Long stack-trace URLs [unconfirmed end to end] |
| C. Single-file output | Prompt the model to emit one HTML file | Simplest. Contradicts "folder of code files" and limits project size |
| D. Service worker virtual server | Serve virtual files from a path | An opaque-origin frame is not controlled by the parent's service worker [unconfirmed]; usually needs a second origin |
| E. Sandpack | See section 6 | Hosted bundler on a third-party domain |

- esbuild in the browser: install `esbuild-wasm`, call `initialize({wasmURL})`, runs in a worker by default, async API only ([source](https://esbuild.github.io/api/)) [doc]. It strips TS types without checking them [unconfirmed from this fetch; well known]. Bundling loops never execute code, so build time is safe.
- Import maps must be inline and come before the modules that need them. Some browser versions allow only one ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Elements/script/type/importmap)) [doc].
- npm packages: mark bare imports external and map them to `https://esm.sh/pkg@version`. `?deps=` pins dependencies and `?external` leaves specifiers for the import map ([esm.sh](https://esm.sh/)) [doc]. esm.sh is MIT; its page states no rate limit or uptime promise.
- `esm.sh/react@19` and jsDelivr return `Access-Control-Allow-Origin: *` with `Origin: null` [measured], which module loading from an opaque frame needs.

## 5. Transpilers and type checking

- **Babel standalone**: `Babel.transform(code, {presets})`, with `typescript` and `react` presets and `data-type="module"` for script tags. Docs call it meant mainly for prototyping ([source](https://babeljs.io/docs/babel-standalone)) [doc]. It is per file, so multi-file still needs section 4.
- **TypeScript 6 in browser**: `transpileModule` only transforms. Type errors need a `Program` or LanguageService over an in-memory host ([wiki](https://github.com/microsoft/TypeScript/wiki/Using-the-Compiler-API)) [doc]. In the browser you must also supply the `lib.*.d.ts` files, and there is no `ts.sys` [unconfirmed; `@typescript/vfs` is the usual helper]. It gives structured diagnostics that can be fed to a repair loop. Types for npm packages are extra work.

## 6. Sandpack

- Toolkit for live editing and preview, built on CodeSandbox's bundler ([docs](https://sandpack.codesandbox.io/docs/)). Apache-2.0 ([repo](https://github.com/codesandbox/sandpack)) [doc].
- By default the bundler is loaded from `{version}-sandpack.codesandbox.io`. You can self-host it by building `codesandbox-client` and setting `bundlerURL` ([guide](https://sandpack.codesandbox.io/docs/guides/hosting-the-bundler)) [doc]. No special headers for the default setup [unconfirmed].
- Node-style templates use **Nodebox**, under the Sustainable Use License 1.0: internal business, non-commercial or personal use only ([LICENSE](https://raw.githubusercontent.com/codesandbox/nodebox-runtime/main/LICENSE)) [doc]. A free hobby site fits [inference].
- Maintenance: no deprecation notice found. CodeSandbox joined Together AI, and recent Sandpack activity looks low ([Snyk](https://dev.snyk.io/advisor/npm-package/@codesandbox/sandpack-client), [changelog](https://codesandbox.io/changelog)) [unconfirmed].
- Has a tests component (`SandpackTests`, Jest-like) with result callbacks [unconfirmed, not fetched].
- Trade-off: fastest route to a polished preview for React and similar, at the price of a third-party runtime dependency and less control over errors and timeouts.

## 7. WebContainers

- Production use of the API in a commercial, for-profit setting, or to serve customers, prospects or employees, needs a licence. Prototypes and POCs do not ([source](https://webcontainers.io/enterprise)) [doc]. StackBlitz says it is free for open source ([intro](https://webcontainers.io/guides/introduction), [launch post](https://blog.stackblitz.com/posts/webcontainer-api-is-here/)). I found no explicit hobby clause; a non-commercial open-source demo appears to be allowed [inference].
- The npm client `@webcontainer/api` is MIT [measured]; the runtime it loads from StackBlitz is governed by their terms.
- Requires `Cross-Origin-Embedder-Policy: require-corp` (or `credentialless`) and `Cross-Origin-Opener-Policy: same-origin` ([headers](https://webcontainers.io/guides/configuring-headers)) [doc].
- Fully supported on desktop Chromium; Safari 16.4+ beta, Firefox alpha/beta; blocking third-party cookies can break it ([support](https://webcontainers.io/guides/browser-support)) [doc]. Mobile is not covered.
- Real Node.js and npm, so real test runners with JSON reporters, and processes can be killed [unconfirmed from these pages].
- Boot and `npm install` times and size: not measured.
- COEP affects other cross-origin resources: `require-corp` needs CORP or CORS on them; `credentialless` relaxes this for no-cors requests ([MDN](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Cross-Origin-Embedder-Policy)). `credentialless` shipped in Chrome 96; other browsers were unconfirmed in the older [Chrome post](https://developer.chrome.com/blog/coep-credentialless-origin-trial).

## 8. Web Workers

- `terminate()` kills a worker immediately ([MDN](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)) [doc]. This is a reliable free timeout for infinite loops. No headers needed.
- No DOM. `fetch`, WebSocket and IndexedDB are available ([same](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)) [doc].
- A blob or data worker inherits the creator's CSP ([same](https://developer.mozilla.org/en-US/docs/Web/API/Web_Workers_API/Using_web_workers)) [doc].
- A plain worker is **not** an isolation boundary: it has the page's origin, so it can use IndexedDB and same-origin requests [inference]. For isolation, create the worker from inside the sandboxed iframe [unconfirmed that blob workers start in opaque frames in all browsers; Firefox has related test work, [2089920](https://bugzilla.mozilla.org/show_bug.cgi?id=2089920)].
- Best fit: unit tests of pure logic. Post `{tests:[{name, ok, error, ms}], console:[...]}` and terminate on timeout.

## 9. QuickJS-wasm

- [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten), MIT ([LICENSE](https://raw.githubusercontent.com/justjake/quickjs-emscripten/main/LICENSE)). Core plus one variant is about 1.3 MB installed [doc].
- `setInterruptHandler` or `shouldInterruptAfterDeadline` stops loops; `setMemoryLimit` and `setMaxStackSize` cap resources; `setModuleLoader` resolves virtual ES modules (async loading needs the larger asyncify build) [doc].
- No DOM, no Node APIs, no TypeScript; you provide `console` and any host functions [inference]. No special headers.
- Strongest isolation and deterministic limits here, but code that expects browser or Node APIs fails. Run it in a worker so the UI stays smooth.

## 10. Pyodide (Python)

- Distributions: CDN, a core archive, or a full archive of 200+ MB; any static host with correct WASM MIME and CORS works ([deploying](https://pyodide.org/en/stable/usage/downloading-and-deploying.html)) [doc].
- `threading`, `multiprocessing` and `sockets` import but do not work; `tkinter`, `curses`, `venv` and others are removed ([constraints](https://pyodide.org/en/stable/usage/wasm-constraints.html)) [doc]. So no servers or GUIs.
- `pytest` 9.0.2 and `micropip` are in the 314.0.8 lock file [measured]. `unittest` is stdlib. JSON results: a small pytest plugin using `pytest_runtest_logreport`, or a custom unittest result class [unconfirmed].
- `input()`: `setStdin` takes a handler; the browser default is `prompt()`. The handler is synchronous. `setStdout`/`setStderr` capture output ([streams](https://pyodide.org/en/stable/usage/streams.html)) [doc]. For tests, feed scripted input lines. A truly interactive terminal needs `Atomics.wait` with cross-origin isolation, or re-running with accumulated input [inference].
- Timeouts: graceful interrupt needs a worker plus SharedArrayBuffer, hence COOP/COEP ([interrupts](https://pyodide.org/en/stable/usage/keyboard-interrupts.html)) [doc]. Without headers, `worker.terminate()` still works but costs a fresh Pyodide boot [inference].

## 11. In-browser terminals for CLI programs

- [xterm.js](https://xtermjs.org/) (MIT [measured]) is only the display and keyboard front end [inference]. You wire it to Pyodide, a worker or WebContainers.
- For a demo, a `<pre>` output pane plus a "program input (one line per prompt)" box covers most CLI programs without line editing or cross-origin isolation [inference].
- Languages that need a native compiler (Go, Rust, C, Java) have no runner among the options here; offer download only [inference].

## 12. Gemini built-in code execution

Source: [code execution docs](https://aistudio.google.com/docs/code-execution) [doc].
- Python only. 30 second limit. Fixed library list; no installs. File input, mainly text and CSV; graphs through matplotlib.
- The model may regenerate on error up to 5 times. Response parts: `text`, `code_execution_call`, `code_execution_result`.
- No extra tool fee; generated code and results are billed as tokens, so they use up token quota.
- Gemini 3 and 4 models can combine it with other tools. The page says nothing about pytest, structured output or network access.
- Free tier: the [pricing page](https://aistudio.google.com/docs/pricing) lists several Flash and Flash-Lite models as free. The [rate-limit page](https://aistudio.google.com/docs/rate-limits) shows no table for general text models; check the project's live limits in AI Studio. Third-party figures conflict (about 5 RPM to 15 RPM).
- Trade-offs [inference]: no client weight and no sandbox to build. But Python only, no preview, the model writes the code that is run (so results are less deterministic than running the delivered files yourself), and each test run spends an LLM request.

## 13. Zip download

| Library | Notes |
|---|---|
| [fflate](https://github.com/101arrowz/fflate) (MIT) | `zipSync({'src': {'a.js': strToU8(code)}})`; also unzips; about 7 KB for zip-only after tree shaking; sync and async |
| [client-zip](https://github.com/Touffy/client-zip) (MIT) | 3.6 KB gzipped; stores uncompressed unless `compress: true` (uses `CompressionStream`); creates only; returns a Response |
| [JSZip](https://github.com/Stuk/jszip) (MIT or GPLv3) | Familiar API, largest, slowest in client-zip's own benchmarks |

For a few hundred KB of text files, speed does not matter [inference]. The download happens in the parent page, so the iframe needs no `allow-downloads`.

## 14. Comparison

| Option | Languages | Headers | Unit tests to JSON | Loop timeout | Isolation |
|---|---|---|---|---|---|
| Sandboxed iframe | HTML/CSS/JS | none | own harness | process isolation on desktop Chromium only | opaque origin |
| + esbuild-wasm | adds TS/JSX, bundling | none | build errors as data | n/a | n/a |
| Web Worker | JS | none | own harness | `terminate()` | weak unless inside sandboxed frame |
| QuickJS-wasm | JS | none | own harness | interrupt handler | strong, no host APIs |
| Pyodide | Python | none; COOP/COEP for soft interrupt | pytest/unittest + hook | terminate, or interrupt | worker: same origin unless sandboxed |
| Sandpack | JS/TS, frameworks, Node via Nodebox | none [unconfirmed] | SandpackTests [unconfirmed] | limited [unconfirmed] | cross-origin frame |
| WebContainers | Node/JS | COOP + COEP | real runners | kill process | StackBlitz runtime |
| Gemini code exec | Python | none | prints in result | 30 s | Google's |

Note on Pyodide isolation: Python there can call JavaScript through the `js` module, so a same-origin worker gives it the page's origin [unconfirmed].

Headers: Cloudflare Pages supports them through `_headers` ([limits](https://developers.cloudflare.com/pages/platform/limits/)) and Vercel through `headers` in [vercel.json](https://vercel.com/docs/project-configuration/vercel-json). COOP/COEP is therefore free to set; the cost is its side effects on third-party resources.

## Facts that matter for a small free-tier demo

1. A web-only scope (HTML/CSS/JS/TS) can be previewed and tested entirely with a `sandbox="allow-scripts"` iframe, with no special headers and no third-party runtime.
2. Never add `allow-same-origin`. As a result, generated apps using localStorage throw unless shimmed.
3. Multi-file projects need bundling or import-specifier rewriting. Parent-made blob URLs are not a safe route into an opaque frame.
4. Infinite loops: `terminate()` (worker) and the QuickJS interrupt are dependable. Iframe isolation is documented only for Chromium.
5. A srcdoc preview inherits the host page's CSP, so design the two policies together.
6. CSP `connect-src 'none'` stops ordinary requests, not every exit (navigation, probably WebRTC).
7. Python adds about 6 MB (Brotli) and no GUI or server support, but pytest is available.
8. WebContainers is the only option here with real Node in the browser. It costs COOP/COEP, narrower browser support and a licence condition for commercial use.
9. Gemini code execution is Python only and consumes LLM quota. It does not run the web output.
10. Untested items to prototype first: data-URL import maps or bundled output inside the opaque frame, the localStorage shim, loop behaviour in Safari and Firefox, and blob workers inside the sandbox.
