---
name: invariant-verification
description: Verify one high-cost invariant that ordinary tests cannot reach by modeling its states and events and exhausting bounded sequences. Use for leases, retries, idempotency, or stale-result rules; do not use it for general feature tests.
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/invariant-verification/SKILL.md@{{template-commit}} -->

# Invariant Verification

## When to use

- A rule must hold across retries, crashes, concurrent attempts, or reordered results, and example-based tests cannot cover the space.
- A lease, idempotency key, stale-result guard, or state machine carries high cost when it breaks.
- A behavior test passes while the failure mode remains reachable in theory.

## How to use

1. Write the invariant as one decidable sentence. Name the scope: which inputs, which pin or attempt, and what counts as a violation.
2. Enumerate the model: states, events, guards, and the bounded sequence length. State the bound explicitly and why it covers the risky interleavings.
3. Map every modeled state and event to the real code path it represents. A model without this mapping proves nothing about the implementation.
4. Prefer driving the real implementation with injected dependencies over rewriting it as a model. Inject reads, clocks, and external calls; keep the production decision logic in the run.
5. Exhaust the bounded sequences, assert the invariant after every step, and report the shortest failing sequence when it breaks.
6. Fix the shared invariant, then re-run the same model and bound. Do not narrow the model to make a failure disappear; if the invariant itself changes, record the reason.
7. Report the invariant, the bound, the mapping, the result, and what the bound does not cover.

## Boundaries

- Do not claim a full formal proof. This is bounded exhaustive verification over a mapped model.
- Do not replace behavior tests; keep one real-path test for each user-visible outcome.
- Do not accept a model that is not mapped to the implementation.
- Do not hide the bound. An unbounded claim from a bounded run is false.
- Do not rewrite production logic into a test-only copy; the copy can drift and prove the wrong thing.
