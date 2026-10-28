---
name: reflect
description: Review a completed task or session for recurring failures, useful patterns, and one structural improvement. Use when experience may need to become a rule, test, skill, or gate.
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/reflect/SKILL.md@{{template-commit}} -->

# Reflect

## When to use

- A task produced a correction, unexpected failure, or repeated workaround.
- A delivery completed and the workflow may have allowed avoidable uncertainty.
- A lesson could improve code, tests, tooling, or agent instructions.

## How to use

1. Review the actual transcript, diff, tests, decisions, and failures rather than memory alone.
2. Separate one-off noise from recurring classes and preserve the concrete evidence for each.
3. Route each lesson to the highest useful owner: architecture, type, gate, test, skill, or documentation.
4. Propose one smallest durable change and one counterexample that should fail before it.
5. Apply the change only when its scope and authority are clear; otherwise record it as a lesson with a revisit condition.

## Boundaries

- Do not turn every inconvenience into a permanent rule.
- Do not rewrite history or product behavior merely to make the reflection look clean.
- Do not record a lesson without a source event and an observable prevention path.
