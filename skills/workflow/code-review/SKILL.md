---
name: code-review
description: Review a change for correctness, security, specification fit, maintainability, and missing evidence. Use before delivery or when the user asks for a review. Do not silently fix the reviewed change.
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/code-review/SKILL.md@{{template-commit}} -->

# Code Review

## When to use

- A branch, change set, or proposed delivery needs an independent review.
- The user asks whether an implementation satisfies its standards and originating requirement.
- A green test suite may still hide a specification, security, or scope problem.

## How to use

1. Establish the scope and originating requirement.
2. Pin the comparison point and confirm the diff is non-empty.
3. Identify the specification, project standards, tests, and callers before judging the change.
4. Read tests first, then changed code and callers. Check correctness and edge cases before style.
5. Judge two axes separately. Check documented standards and maintainability, then check specification fit, missing behavior, and scope creep.
6. Check trust boundaries, secrets, authorization, failure closure, data exposure, and real verification evidence.
7. Determine independence requirements from the pinned contract and repository rules, not from whether the host can dispatch a reviewer. If the requirement source is unclear, mark the requirement unknown and the report blocked. Do not assume that independence is unnecessary.

   When independence is required, mark the corresponding independence requirement not-run and the report blocked if a reviewer is absent, dispatch fails before review starts, or only the author performs a self-review. Keep existing findings and label a single-context report single-context. If review has started but its result or trusted identity cannot be confirmed, mark the corresponding requirement unknown and the report blocked. If a confirmed author self-review claims to be independent, mark that independence assertion failed.

   Bind both axes separately to the same task, repository, comparison scope, exact base/head, per-file digests of uncommitted objects, contract reference and version, and complete requirement set. Record each axis's actual context, author-reviewer relationship, and the source and limitations of trusted identity separately. Context independence, different models, different providers, and different trusted identities are not substitutes for one another. The original author's absence does not prevent a non-author review when identity, object, and contract are pinned. Reassess affected evidence after the object or contract changes. If the affected scope cannot be determined, mark it unknown and do not carry forward a previous pass. Any required item marked failed, unknown, or not-run blocks an unconditional pass.

   If neither the pinned contract nor repository rules require independence, perform the relevant checks or read-only explanation in the current context. Keep findings and label the report single-context. Do not add mandatory review rounds or model panels, and do not claim independence.
8. Report findings first, ordered by severity, with exact file and line evidence. Separate confirmed findings from questions, residual risks, and optional improvements.

## Boundaries

- Do not treat a green test suite as proof that the spec is satisfied.
- Do not report style preferences as blocking defects.
- Do not edit during review unless the caller explicitly changes the task.
- Do not merge standards and specification findings into one score.
