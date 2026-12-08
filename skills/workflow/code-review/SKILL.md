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

1. Establish the scope and originating requirement. Record the task's authorized paths before reading change contents.
2. Capture one review input before either axis starts.

   Resolve `<fixed-point>` with `git rev-parse --verify --end-of-options "<fixed-point>^{commit}"`. Resolve head with `git rev-parse --verify --end-of-options "HEAD^{commit}"`. Set base to `git merge-base <fixed-sha> <head-sha>`. Stop before dispatch if any command fails or any SHA is missing.

   Inventory paths first. Run every command from the repository root, or pass `-C <repo-root>`, so that listed paths and `:(top,literal)` pathspecs share one base. Run each command below with `--no-renames --name-only -z` for diffs or `-z` for untracked files before `--`. Rename detection must stay off here: with it on, a renamed-away path is listed only under its new name, and an authorized deletion would read as unchanged. For this names-only inventory, omit `<allowed-pathspecs>` and keep the final `--`. Compare every path with the authorized task scope. Explicitly record excluded out-of-scope changes. If a scope boundary is unresolved, report a scope conflict and block dispatch. Exclude ignored files, secrets, and credentials from automatic content reads, including tracked paths. Handle explicitly authorized ignored inputs under the pinned contract.

   Replace `<allowed-pathspecs>` with the approved, non-sensitive paths selected from that inventory. Use repository-root literal pathspecs and quote each one, such as `':(top,literal)src/file.js'`. Append `-- <allowed-pathspecs>` to every content command. If the authorized path set is empty, treat the review input as empty and run none of the four content commands. Never express an empty path set with a bare `--`.

   | Input | Command | Contents to read |
   | --- | --- | --- |
   | Merge-base comparison | `git diff --merge-base <fixed-sha> --binary --no-ext-diff --no-textconv -- <allowed-pathspecs>` | The merge-base-to-working-tree patch. It includes committed changes and pending tracked edits. |
   | Staged | `git diff --cached --binary --no-ext-diff --no-textconv -- <allowed-pathspecs>` | The index patch relative to head. |
   | Unstaged | `git diff --binary --no-ext-diff --no-textconv -- <allowed-pathspecs>` | The working-tree patch relative to the index. |
   | Unignored untracked | `git ls-files -z --others --exclude-standard -- <allowed-pathspecs>` | Read and capture each listed file's complete content with the host's file reader. A filename list is not content. |

   Keep each patch and captured file in one immutable input bundle. Preserve every layer when paths overlap. Deduplicate and sort the union of source paths for the review file set. Treat the input as empty only when all four scoped inputs are empty. Untracked-only input is non-empty.

   Record each captured patch and each captured file as a path, a byte count, and a SHA-256 of its content. Sort those records and digest them into one input digest. Reuse the repository's existing recorder format when one is installed and callable; when it is absent, use the host's SHA-256 and name the algorithm in each axis report. Do not add a second recorder to the repository. A repository-wide snapshot is not the scoped review bundle. Do not read unrelated or sensitive files to obtain a review digest.

   Recheck the resolved comparison, selected paths, and captured content before dispatch. If they changed during capture, discard the bundle and capture again. Give both axes this same bundle, source file set, base SHA, head SHA, and input digest. Record those bindings in each axis's report. Do not let either axis independently select or regenerate its diff.
3. Identify the specification, project standards, tests, and callers before judging the change.
4. Read tests first, then changed code and callers. Check correctness and edge cases before style.
5. Judge two axes separately. Check documented standards and maintainability, then check specification fit, missing behavior, and scope creep.
6. Check trust boundaries, secrets, authorization, failure closure, data exposure, and real verification evidence.
7. Determine independence requirements from the pinned contract and repository rules, not from whether the host can dispatch a reviewer. If the requirement source is unclear, mark the requirement unknown and the report blocked. Do not assume that independence is unnecessary.

   When independence is required, mark the corresponding independence requirement not-run and the report blocked if a reviewer is absent, dispatch fails before review starts, or only the author performs a self-review. Keep existing findings and label a single-context report single-context. If review has started but its result or trusted identity cannot be confirmed, mark the corresponding requirement unknown and the report blocked. If a confirmed author self-review claims to be independent, mark that independence assertion failed.

   Bind both axes separately to the same task, repository, captured input bundle, resolved fixed point, base SHA, head SHA, source file set, input digest, contract reference and version, and complete requirement set. Record each axis's actual context, author-reviewer relationship, and the source and limitations of trusted identity separately. Context independence, different models, different providers, and different trusted identities are not substitutes for one another. The original author's absence does not prevent a non-author review when identity, object, and contract are pinned. Invalidate the old input and affected reports when reviewed content, the fixed point, or the contract changes. Capture the new object and reassess affected evidence before a pass applies to it. If the affected scope cannot be determined, mark it unknown and do not carry forward a previous pass. Any required item marked failed, unknown, or not-run blocks an unconditional pass.

   If neither the pinned contract nor repository rules require independence, perform the relevant checks or read-only explanation in the current context. Keep findings and label the report single-context. Do not add mandatory review rounds or model panels, and do not claim independence.
8. Report findings first, ordered by severity, with exact file and line evidence. Separate confirmed findings from questions, residual risks, and optional improvements.

## Boundaries

- Do not treat a green test suite as proof that the spec is satisfied.
- Do not report style preferences as blocking defects.
- Do not edit during review unless the caller explicitly changes the task.
- Do not merge standards and specification findings into one score.
