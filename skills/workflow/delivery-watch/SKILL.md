---
name: delivery-watch
description: Inspect one pull request's CI, review threads, conflicts, and merge readiness in a single read-only pass. Use for a delivery status check; do not use it to merge, comment, or keep a background watcher.
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/delivery-watch/SKILL.md@{{template-commit}} -->

# Delivery Watch

## When to use

- A change is pushed and someone needs to know what still blocks delivery.
- CI, review, or conflict state may have changed since the last check.
- Merge authorization is about to be requested.

## How to use

1. Pin the target: repository and pull request number. Record the current head SHA, base SHA, and the read timestamp.
2. Confirm the host CLI is usable with `gh auth status`. When it is missing or unauthenticated, report `blocked` with the exact missing capability; do not guess state.
3. Read once, read-only:
   - `gh pr view <n> --repo <owner/name> --json number,state,isDraft,mergeable,mergeStateStatus,headRefOid,baseRefOid,reviewDecision,statusCheckRollup`
   - `gh pr checks <n> --repo <owner/name>`
   - unresolved review threads through a read-only command or GraphQL query.
4. Classify every blocker: failing or missing required checks, merge conflict, unresolved review threads or requested changes, stale head (the reviewed SHA is not the current head), draft state, or missing authorization.
5. Report one overall state: `ready`, `blocked`, `unknown`, or `not-run`, with each blocker and its evidence. `unknown` means a required read failed; `not-run` means no open target existed to watch. Never turn either into `ready`.
6. Hand fixes back to `build`, and merge to an authorized role. This skill performs no writes.

## Boundaries

- Read-only: never merge, push, comment, approve, dismiss a review, or change pull request state.
- `single-pass` is this skill's whole scope. The project execution contract (`docs/agents/execution.md` by default) defines the `drive` and background-watch modes in P13; background watch also needs host wake-up capability, which is not installed by default, and the platform observer only provides a single read. Do not build a second reader or a polling loop here.
- One pass only: no polling loop, no background process, no scheduled wake-up.
- Do not treat an empty check list as passing when required checks are configured.
- Do not act on a stale head; re-read after any fix.
- Do not claim readiness from a cached or partial response.
