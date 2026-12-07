# AGENTS.md

## authority (design vs implementation)

- `draft/` — **human design source of truth**: game goals, mechanics and approved answers. Keep with minimal changes unless strong reason.
- `plan-*.md` — standalone design roadmaps derived from `draft/`. Never an implementation diary.
- `code-index.md` & source code — **current implementation only, NOT approved design law.** Previous agents may have misunderstood `draft/` or added workarounds. If code or a plan conflicts with `draft/`, follow `draft/` (or ask if unclear) instead of preserving an earlier implementation choice.
- never write worklogs, test counts, feature inventories or current-phase status into `AGENTS.md`.

## style

- use a single tab indentation. LF end.
- `const $ = id => document.getElementById(id);`
- avoid deep nesting of braces `{ }` and long `if-else`. Flatten with early returns, helper functions, or flat data tables.
- avoid duplication of code.
- avoid allocations in the hot path (per-frame loop, sim, render): no `new {}`, `[]`, object literals, closures, or string concat in the frame loop. Reuse preallocated buffers / typed arrays / scratch objects; allocate once at setup, mutate in place per frame. Use best judgment.
- comments say why and decisions only; what-code-does belongs in names.
- 0-2 comments per function is normal. 3+ usually means names or structure are wrong — rename or restructure, don't comment.
- no banners, no commented-out code, no TODOs in code — that goes to plan or findings instead.
	good: `// 2x step: halves samples, still >60fps (plan 0.3, log 11-02)`
	not good: `// increment i`, `// loop over items`
- no legacy support, no old versions, no outdated browsers, no leftovers and no over-protecting from unreal edge cases. Keep clean architecture.
	good: `obj.data.action()` / `obj.action(obj.data)` · not good: `getObj().data().action()`

## runtime

- `file://` friendly, classic `<script>` tags, no modules, no build.
- guard `module.exports` so files also run under node.
- no internet links: vendor any lib as a local js file.

## ui text (game and prototypes)

- do not redraw text on pause: paused frames touch neither DOM text nor canvas text; the input handler that changes something repaints it.
- do not redraw text every frame: DOM panels and canvas labels refresh at 2..5 fps; canvas labels go to a cached layer that is blitted per frame.
- logs and data worth copying to chat (logs, info panel, inspector) get a ⧉ button that copies plain text to the clipboard.

## architecture & file ownership

- `index.html` defines script load order. Plain top-level globals, no per-file IIFE, no modules.
- one composer file owns root, `$`, shared objects and the boot tail. It implements nothing.
- feature files own their state and DOM refs. Never reach into another file's internals.
- shared code gets a named owner. No junk drawers: no `state.js`, `utils.js`, `misc.js`, `common.js`.
- no definition-time cross-file reads: other files' code is called from inside functions only.
- top-level names must not collide with `index.html` ids (`window[id]` binding). Check before adding any global. On collision: rename the newer binding; collision patterns -> findings.
- every source file starts with a 1-2 line header (`// owns: ...` / `// edit for: ...`); `head -12` decides relevance — never read a full file just to learn what it is.
- keep files under ~600 lines where practical; go beyond that only with a reason.
- `code-index.md` indexes all files, classes and owned globals across the game and prototype labs — update `code-index.md` when ownership changes.
- new code goes to its owner, never appended "because the file is already there". No owner exists -> new file + header + `code-index.md` entry.
- moves are pure moves: contiguous ranges, snap to enclosing declarations, no behavior change. Refactor or dedup mixed into a move = defect (separate plan, record idea in findings).
- read `units-and-scales.md` before touching diffusion rates or the tick; record reusable agent lessons in `findings-pitfalls-skills.md`.
- read `engine-differences.md` before "fixing" a mechanism missing from one transfer mode: engines are never required to be 100% identical, and identity-bound features (food bags, hunger, wallets) belong only where identity exists. Close a deliberate gap with a sentence, not code.
- prototype labs are rules labs, not second games: test economy/monetary rules in `prototype/` until their plan gate, then port the kernel to the main game and build gameplay features in the game.

## plans = LLM roadmap

- `draft` -> ask if something is not clear -> update `draft/` with user's answers -> `plan-*.md`.
- final plan = standalone design artifact, written as if implemented today: no references to chat, to what was tried, or to what was done. Usable for a fork or reimplementation.
- plan numbers (`0.1`, `gui.1`) identify subjects, not version or execution order.
- keep numbers in standing plans synced with their owning source file in the same edit.

## worklogs

- worklog = index + evidence, not a diary. Readers: bisecting regressions or reimplementing.
- named after its plan in `archive/` (`archive/<subject>-worklog.md`), entry <= 15 lines:
	- plan id
	- changed: file + nature (`move`/`feature`/`fix`), one line each
	- validation: what ran, result, key numbers
	- decisions and why — the only part anyone rereads
	- pitfalls: one line here, full note in `findings-pitfalls-skills.md`
	- next step suggestion
- never record: plan restatement, attempt narrative, code walkthrough. Git has the diff.
- placement of process text:
	- `archive/` — how it was done
	- `findings-pitfalls-skills.md` — reusable lessons
	- `README.md` — how to run only, <=10 lines, changes only when run instructions change
	- in-game help / tooltips — written as if the product shipped today
- dev-process text anywhere else (`README.md`, in-game help, UI, tooltips, `AGENTS.md`) = defect.

## experiments & validation

- `experiments/` — node measurement scripts, never loaded by the page. Machine-format logs (`fps_pre=58 fps_post=61 plan=0.3`). Keep only runs that produced a decision; prune the rest when the plan closes.
- scope = blast radius of the change. Never "run everything to be safe":
	- `L0` `node --check` on touched files. Every edit batch. Seconds.
	- `L1` targeted smoke of the touched area (`smoke`, `dom_smoke`, or lab `node --test`). After a behavior change or code move.
	- `L2` full suite + manual pass list (lives in the plan). Plan completion, handoff, or shared/boot files touched (`index.html`, load order, `main.js`).
- previous stage's validation stands until something it covers changes. Batch checks at checkpoints, never per file inside one move.
- one file per commit when committing (bisectable).

## workflow

- before all topics have minimal implementation, do not implement 100% of one draft topic at once: build the simplest minimal slice first to see how the whole game works together.
- start work with review of the previous task (comment budget, worklog format, placement, draft alignment). Fix compliance in place, one line in your own worklog; rerun only what your fix touches.
- review the next step plan; improve it only with a concrete reason, then implement.
- record steps and validation in `archive/*-worklog.md` per `## worklogs`, and end with a next step suggestion.

## sandbox & housekeeping

- `git push` returning "Invalid username or token" is expected in some sandboxes; no need to investigate or report.
- this file is editable standing process law: fix bad rules in place, prune dead rules when a plan closes, and keep `AGENTS.md` < 150 lines.
