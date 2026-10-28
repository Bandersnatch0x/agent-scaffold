---
name: codebase-design
description: Shape a maintainable module boundary by identifying ownership, reducing reader load, and hiding complexity behind a small interface. Use when code is hard to trace or a new layer is being proposed.
---

# Codebase Design

## How to use

1. Identify the question a caller needs answered and the state it must provide.
2. Find current owners, callers, duplicated invariants, and one-caller wrappers.
3. Move repeated domain knowledge behind the owner that can enforce it.
4. Prefer a deep interface over a wide chain of pass-through helpers.
5. Keep boundary parsing at the edge and business rules in pure code.
6. Verify that the proposed shape deletes branches, invalid states, or hidden reader state.

## Boundaries

- Do not create a generic framework without a real second use.
- Do not relocate complexity and call it simplification.
- Do not change behavior under a structure-only refactor.
