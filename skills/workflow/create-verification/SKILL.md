---
name: create-verification
description: Generate a project-local verification skill that launches, drives, and proves a feature the way a user does. Use when a repository has no scripted control path; do not use it for a one-off manual check.
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/create-verification/SKILL.md@{{template-commit}} -->

# Create Verification

## When to use

- A feature has no repeatable way to drive it like a user.
- Documentation claims a workflow works but no live evidence is retained.
- A new integration needs a safe acceptance path before implementation is called complete.
- An existing recipe proves one convenient entry point while other user paths stay unproven.

## How to use

1. Interview the repository, not the user. Answer from code, and ask only what cannot be observed:
   - Surface: web UI, CLI or TUI, desktop app, HTTP service, mobile app, or library. Pick the primary one and name the rest.
   - Run: the repository's own documented start command, plus ports, environment variables, seed data, and auth.
   - Drive: reuse existing harnesses first, such as browser specs, expect or PTY scripts, debug ports, and callable HTTP endpoints. Only then choose a generic recipe for the surface.
   - Observe: screenshots, terminal transcripts, response bodies, logs, exit codes, and database state.
   - Isolation: whether two instances can run side by side. When they cannot, the generated skill must refuse to drive a shared instance twice.
2. If the checkout does not build or start as-is, fix that first or report it precisely. A skill written against a broken base teaches wrong steps.
3. Generate `.agents/skills/verify-<app>/SKILL.md` with frontmatter (`name: verify-<app>` and an English description naming the app, the surface, and the trigger) and these sections, all grounded in observed values:
   - Launch: the exact command, the readiness signal, and teardown.
   - Doctor: one read-only check that answers whether the instance is worth driving.
   - Drive: real selectors, commands, and route paths from this repository, never examples. Prefer stable handles over coordinates and tab order.
   - Evidence: what proves the path, where it is kept, and the proof standard. Exercise the real user path, capture the action and the resulting state, verify side effects, and allow mocks only where a production boundary already isolates the external system.
   - Cleanup: remove only resources the run created. Never clean up user-owned processes or data, and never remove the evidence.
   - Helpers: every shipped script is executable, and its invocation is written in the body.
4. Seed the feature map at `.agents/skills/verify-<app>/features/`: a `README.md` index plus one file per user-facing feature, starting with the top three to five. Each file states what the feature is, how a user reaches it, how to drive it with this harness, what observable end state proves it works, and known gotchas. The generated skill is a project asset, not a scratch file: keep its skills subtree version-controlled the way `/setup agents` does, or mark it local-only in the handoff and state that cross-session maintenance is not promised.
5. Prove the generated skill before handing it over: launch, doctor, drive one mapped feature, capture evidence, and clean up. After cleanup, confirm the evidence still exists at the named location. Run cleanup after failed iterations too, so broken attempts do not strand processes and ports.
6. Hand ongoing alignment to `maintain-verification` after the generated skill is proven.

## Boundaries

- Do not leave placeholders. Mark anything the code cannot answer as `confirm with a human`.
- Do not deliver a generated skill that was never executed. It is a draft, not a deliverable.
- Do not call a mock, a help screen, or a test-only endpoint end-to-end evidence.
- Do not hide a product regression by changing the verification recipe.
- Do not generate a per-project driver where the fixed browser asset already fits. `/setup verify` owns that browser CDP driver; this skill owns surfaces that need their own harness.
- Do not generate a feature map from routes alone. A listed path that no run has reached is `not-run`, not `passed`.
