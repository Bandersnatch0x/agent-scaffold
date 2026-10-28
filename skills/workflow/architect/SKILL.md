---
name: architect
description: Design a non-trivial change before implementation by tracing the existing system, defining data shapes and module boundaries, and comparing viable whole-system designs. Use when a change crosses boundaries or a local patch would create a new abstraction.
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/architect/SKILL.md@{{template-commit}} -->

# Architect

## When to use

- The change crosses modules, state owners, permissions, or external boundaries.
- Several designs could satisfy the requirement.
- Repeated local fixes suggest that the current shape is wrong.

## How to use

1. Trace the real entry point, callers, state, side effects, tests, and failure paths.
2. State the user-visible behavior, data shape, owner, write set, and invariants.
3. Produce two or three structurally different designs.
4. Compare interface depth, failure behavior, migration cost, and verification seams.
5. Choose the smallest design that makes illegal states difficult to construct.
6. Implement against the chosen sketch and record any deviation as design feedback.

## Boundaries

- Do not implement while the core shape is unresolved.
- Do not add an abstraction only because a future caller might exist.
- Do not preserve a legacy API without a current consumer and a removal plan.
