<!-- scaffold-stamp: agent-scaffold/templates/skill/verify/references/cases/README.md@{{template-commit}} -->

# Browser verification cases

Each case is JSON with `schemaVersion: 1`, an `id`, optional `target.id` or `target.url`, `sideEffects` set to `none` or `recipe-owned`, and a `steps` array.

Supported step types are `navigate`, `click`, `wait-for`, `assert-text`, and `snapshot`. A step uses only the fields needed by its type, such as `url`, `selector`, `text`, and `timeoutMs`.

Use `sideEffects: none` for read-only paths. If a case creates state, set `sideEffects: recipe-owned` and declare `cleanup` steps in the same format. The driver never invents cleanup and never removes evidence.
