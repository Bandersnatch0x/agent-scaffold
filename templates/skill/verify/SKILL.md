---
name: verify
description: Drive a real browser through a target project's verification cases and retain inspectable evidence under .scratch/verify. Use for browser regression checks and acceptance; do not use it to edit product code or manage browser processes.
---
<!-- scaffold-stamp: agent-scaffold/templates/skill/verify/SKILL.md@{{template-commit}} -->

# Browser Verification

## When to use

- A browser-facing feature needs a repeatable acceptance or regression pass.
- A change must be checked through a real user path instead of a mock or help output.
- A fresh session needs a target-project verification entry point.

## How to use

1. Start the target browser with remote debugging enabled. This skill never starts, stops, or closes the browser.
2. Set `VERIFY_CDP` or pass an explicit `--cdp <endpoint>`, then run `node .agents/skills/verify/scripts/run.mjs doctor --cdp <endpoint>` and confirm exactly one usable page target, or pass `--target-id`.
3. Run `node .agents/skills/verify/scripts/run.mjs snapshot --cdp <endpoint>` for a read-only baseline, or run a case from `references/cases/` with `run --case <path> --cdp <endpoint>`.
4. Read the generated `run.json`, `manifest.json`, and `events.ndjson` under `.scratch/verify/<run-id>/`. A runtime pass requires the evidence to be present and independently readable.
5. Report `passed`, `failed`, `blocked`, `unknown`, or `not-run`; do not turn a missing browser into a pass.

## Boundaries

- Drive and observe only. Never edit product code or delete user browser data.
- The driver connects to an existing CDP page and disconnects only its own socket.
- Evidence is local process output and stays under `.scratch/verify/`; it is not a product or documentation artifact.
- Cases with `sideEffects: recipe-owned` must declare cleanup actions. Unsupported actions stop before the browser is driven.
