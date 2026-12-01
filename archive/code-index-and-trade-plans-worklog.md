plan: prototype/20261201-prompt.md — AGENTS.md separation, trade/engine guide & parity plans
changed: AGENTS.md — stripped worklog/test-count/file-catalog bloat (216 -> 98 lines), clarified draft > plan > code authority (fix)
changed: code-index.md — extracted factual file, class and global ownership index across game and both B2 labs (move/doc)
changed: prototype/economy-engines-guide.md — plain-English explanation of particle trade terms, cell-vs-particle correspondence and 6 draft mismatches (doc)
changed: plan-particle-trade-natural.md — standalone plan for single-predicate buyer checkout, stationary parcel coalescing and draft-faithful founding/wood/takeover (plan)
changed: plan-cell-b2-parity.md — standalone plan to bring price-model-b2 to monetary, wood-chain, founding and bank parity while keeping Eulerian flow dynamics (plan)
validation: `git diff --check` pass; `wc -l AGENTS.md` = 98 (< 150 limit); verified every indexed file/class against `index.html` load orders; doc-only, no sim rerun
decisions: separated `code-index.md` from `AGENTS.md` with explicit "implementation only, not design law" banner so agents follow `draft/` instead of prior workarounds
decisions: replaced timeout deletion of non-perishables (`stranded`) in the particle plan with stationary same-owner parcel coalescing + cash-backed `minParcel` bid gating
pitfalls: writing lab implementation summaries and test counts into `AGENTS.md` caused later agents to treat workarounds (paid stakes, coal timeout deletion) as law
next: confirm the 3 open design choices in `plan-particle-trade-natural.md`, then implement `T.1–T.2` (particle trade cleanup) or `C.1–C.2` (cell B2 parity)
