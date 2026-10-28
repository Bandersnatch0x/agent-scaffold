---
name: codebase-design
description: Shape a maintainable module boundary by identifying ownership, reducing reader load, and hiding complexity behind a small interface. Use when code is hard to trace or a new layer is being proposed.
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/codebase-design/SKILL.md@{{template-commit}} -->

# Codebase Design

## When to use

- A module is hard to understand because its interface exposes too much internal knowledge.
- Several callers repeat the same invariant or navigation chain.
- A new seam, adapter, wrapper, or abstraction is being proposed.

## How to use

1. Identify the question a caller needs answered and the state it must provide.
2. Find current owners, callers, duplicated invariants, and one-caller wrappers.
3. Describe the interface as everything a caller must know, including ordering, errors, configuration, and performance constraints.
4. Move repeated domain knowledge behind the owner that can enforce it.
5. Prefer a deep interface over a wide chain of pass-through helpers. Introduce an adapter only when two real implementations vary.
6. Keep boundary parsing at the edge and business rules in pure code.
7. Verify that the proposed shape deletes branches, invalid states, or hidden reader state.

## Boundaries

- Do not create a generic framework without a real second use.
- Do not relocate complexity and call it simplification.
- Do not change behavior under a structure-only refactor.
