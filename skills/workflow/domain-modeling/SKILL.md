---
name: domain-modeling
description: Establish and sharpen the vocabulary, ownership, and invariants of a codebase before changing stateful logic. Use when terms or repeated shape assumptions are drifting.
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/domain-modeling/SKILL.md@{{template-commit}} -->

# Domain Modeling

## When to use

- The same concept has multiple names or subtly different meanings.
- Branches repeat a shape assumption that should be represented explicitly.
- A new stateful feature needs terms, invariants, or ownership before code.

## How to use

1. Read and reuse the project glossary and accepted decisions.
2. When the choice still depends on an unclear relation, state the relation, its conditions, the evidence, and its effect on the choice.
3. Confirm first, then write only into the existing home; when the existing vocabulary and relations are enough, do not re-list terms.
4. Add only relations that change a later choice, and extend the project glossary already in use instead of creating a second one.
5. Shape code, tests, and error messages around the agreed terms.
6. Check that illegal combinations are harder to construct and that callers do not reimplement the invariant.

## Boundaries

- Do not rename a domain concept only for stylistic consistency.
- Do not create a glossary entry for an implementation detail with no shared meaning.
- Do not let a new term silently contradict an accepted decision.
