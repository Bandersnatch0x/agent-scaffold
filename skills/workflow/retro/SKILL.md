---
name: retro
description: Turn a completed delivery or failed attempt into one evidence-backed improvement to skills, checks, tooling, or project instructions. Use after review and pull request closeout; do not rewrite product history.
disable-model-invocation: true
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/retro/SKILL.md@{{template-commit}} -->

# Workflow Retrospective

## When to use

- A delivery exposed a repeated correction, missing gate, or avoidable uncertainty.
- A verification failure or review finding suggests the workflow can prevent the class next time.
- A completed session needs one durable lesson before release closeout.

## How to use

1. Read the actual diff, tests, decisions, review findings, and failure evidence.
2. Separate one-off environment noise from a recurring failure class.
3. Name the smallest owner that can prevent recurrence: type, architecture, test, check, skill, or instruction.
4. Propose one concrete change and one counterexample that should fail before the change.
5. Apply only changes within the current authorization. Otherwise record the lesson in the process area with a revisit condition.

## Boundaries

- Do not edit product code merely to make the retrospective look complete.
- Do not turn an unverified suspicion into a permanent rule.
- `pr` owns delivery evidence; `ship` owns release order, rollback, and handoff.
