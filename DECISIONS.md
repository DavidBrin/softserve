# Decisions

- **D1 Vercel, not Cloudflare.** Gemini reportedly rejects some Cloudflare egress by location.
- **D2 The browser runs the pipeline.** Tests must run there, and each model call then fits a short function. Closing the tab pauses the run; it is saved and can continue.
- **D3 One writer.** See the brief. Subagents judge; they do not write in parallel.
- **D4 Two output kinds, web and python.** Both can really be run for free in a browser. Anything we cannot run we would have to call untested.
- **D5 Vanilla web output.** No build step means the preview is the same code as the download.
- **D6 Tests ship with the download** and run with `node --test` or `python -m unittest`.
- **D7 The free tier's region rule is enforced in code** for the EEA, UK and Switzerland.
- **D8 No accounts, no server storage.** Runs live in the visitor's browser.
- **D9 Two spec reviews before any code** (feasibility, drift from the request). Both said revise. All 21 findings were accepted, among them: forms never submit in a Chromium frame without `allow-forms`; Pyodide only starts in a data-URL module worker; downloads need a single-file copy because modules are blocked from disk; the "TODO" ban would have rejected every to-do app.
- **D10 No follow-up edits in v1.** The conversation covers the request, the questions and the result.
