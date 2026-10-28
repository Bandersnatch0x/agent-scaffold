---
name: code-review
description: Review a change for correctness, security, specification fit, maintainability, and missing evidence. Use before delivery or when the user asks for a review. Do not silently fix the reviewed change.
---

# Code Review

## How to use

1. Establish the scope and originating requirement.
2. Read tests first, then changed code and callers.
3. Check correctness and edge cases before style.
4. Check trust boundaries, secrets, authorization, failure closure, and data exposure.
5. Check architecture, duplication, dead paths, and test behavior.
6. Report findings first, ordered by severity, with file and line evidence.
7. Separate confirmed findings from questions, residual risks, and optional improvements.

## Boundaries

- Do not treat a green test suite as proof that the spec is satisfied.
- Do not report style preferences as blocking defects.
- Do not edit during review unless the caller explicitly changes the task.
