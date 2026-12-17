---
name: setup
description: Assemble agent assets from local scaffold templates into the current repository. Use for initializing agent conventions, adding a validator or hooks, installing runtime assets, or creating a skill or plugin skeleton.
disable-model-invocation: true
argument-hint: "agents | runtime | validator | hooks | skill <name> | plugin <name>"
---

# /setup

Assemble agent assets from this repository into the current project. Each subcommand is a strict scope boundary.

| Command | Installs |
| --- | --- |
| `/setup agents` | Root agent rules, thin `CLAUDE.md`, workflow and tracker documents, the native workflow pack, and seven stage skills. No external workflow package is required. |
| `/setup runtime` | Read-only authorization and platform-observer assets by default. The trusted control plane, remote-writing merge executor, and local-command task recorder each require their own explicit opt-in. |
| `/setup skill <name>` | One skill skeleton. |
| `/setup verify` | Browser verification skill, case directory, and CDP driver. Evidence stays under `.scratch/verify/`. |
| `/setup plugin <name>` | One plugin skeleton with manifests and a skill directory. |
| `/setup validator` | The mechanical validator and its configured checks. |
| `/setup hooks` | Project-side and host-side hook assets. |

Unknown or missing subcommands fail with the usage table. Missing skill or plugin names require one question and then stop.

## Common Start

Every subcommand follows this sequence.

1. Read the template source at `{{template-source}}`. If it is missing, stop and tell the user to clone it. Do not fetch it for the user.
2. Read the source branch, short commit, and porcelain status.
3. Report the source as `template source <path> @ <branch>/<short-sha>`. Append `+dirty` when the source is dirty.
4. Stop for confirmation when the source branch is not `main` or the source is dirty.
5. Use the reported commit as the permanent stamp. Keep stamp lines in assembled files.
6. Treat values already present in the invocation as answers. Do not invent a skip-all flag. `Accept all recommendations` is a decision for a numbered batch, not a flag.

## Write Safety

- Approval is per file. Group pending files into numbered batches.
- Do not write unapproved changes or silently overwrite user-authored files.
- Collision drafts must include absorbed and unabsorbed item lists with reasons.
- Existing project files must be tracked and clean before an assembly write.
- Before writing, inspect the target repository root and each existing path component below it through the destination for symbolic links or Windows directory junctions. If you find one, stop the file batch and report its exact path. Do not follow or remove the link or change its target. If you cannot determine whether a checked path is a symbolic link or a directory junction, stop and report that limit.
- A stamped file has three states. The current stamp is no-op, an old stamp reports a diff and stops, and a `+dirty` stamp requires a new approved diff.
- An unstamped file follows the collision-draft path.
- `CLAUDE.md` containing only `@AGENTS.md` is a thin-reference exception. Substantive content still requires its own diff.

## Skill metadata

Use only `name`, `description`, `disable-model-invocation`, and `argument-hint` in skill frontmatter. Keep fields at column zero between `---` lines. Use LF or CRLF and one scalar per line. Do not use duplicate or unknown keys, tabs, nested values, collections, anchors, tags, or block scalars.

Require non-empty strings for `name` and `description`. An optional `argument-hint` must also be a non-empty string. Keep `name` in lowercase kebab format within 64 characters and `description` in English within 1024 characters. An optional `disable-model-invocation` must be the unquoted lowercase boolean `true` or `false`.

Use plain, single-quoted, or double-quoted strings. Quote ambiguous colons, boolean-like text, numbers, and dates when they are strings. Escape a single quote by doubling it. Use only JSON-compatible escapes inside double quotes. Reject empty values, bad quotes, and decoded control characters.

After filling slots and source stamps, validate each assembled skill with the source repository's `scripts/checks/skill-metadata.mjs` parser. Require present frontmatter and no errors. This check does not prove host discovery or grant additional write approval. Report host discovery separately as verified, blocked, unknown, or not-run from actual evidence.

## /setup agents

1. Read `templates/agents/SLOTS.md` for files, destinations, parameters, slots, optional sections, and stamp rules.
2. Inventory project files and pass the tracked-clean gate before choosing new, current, stale, dirty, or collision paths.
3. Determine language and multi-agent execution. Use repository facts where possible.
4. Scan for gate commands, document locations, tracker routing, local process paths, and existing ignore rules. Produce prefilled slot proposals.
5. Present unresolved slots as one numbered batch with recommended values. The gate command is mandatory.
6. Prepare collision drafts and dirty-stamp drafts. Do not write them until their file diffs are approved.
7. Assemble each approved file, replace slots, process optional sections, remove assembly instructions, normalize to exactly one trailing newline, and preserve the stamp.
8. Copy the seven stage skills into `.agents/skills/`. They are assembly output and ship with the repository: keep them version-controlled while the rest of the local plane stays ignored.
9. Copy the native workflow pack from `skills/workflow/` to `.agents/skills/agent-workflow/`, replace each native stamp placeholder with the source commit, and verify the complete file set and entry. Keep the pack version-controlled.
10. Run the confirmed gate command in the actual target repository. A non-zero result must be reported as dirty inventory, bad slots, or missing configuration, with the original violation lines. Never relabel red as green.

The local process directory's contents must be ignored together with one complete pass over process artifacts, build caches, and external install artifacts, except its `skills/` subtree (`<dir>/*` plus `!<dir>/skills/`): the stage skills and native pack are assembly output and ship with the repository. A colliding existing rule such as `build/` needs a trailing re-include at the end of the ignore file. Merge that change without reordering existing ignore rules.

## /setup runtime

Runtime assets are a separate family. They are not implicit in `/setup agents`.

1. Read `templates/runtime/SLOTS.md`.
2. Require the base agent assets and target gate to be ready.
3. Install `automation-policy.mjs` and `platform-observer.mjs` by default. Install `control-plane.mjs` only when it is explicitly selected as the trusted signing component; selecting it never selects the merge executor. Install `merge-executor.mjs` and `task-record.mjs` only when each asset is explicitly selected. Selecting one never selects another; neither a default nor a bulk selection enables them.
4. Copy runtime sources to `scripts/` and tests to `scripts/checks/`. Apply the existing stamp and collision rules.
5. For the control plane alone, require an existing outside-repository control home (`AGENT_SCAFFOLD_CONTROL_HOME`), an outside-repository signing-key file (`AGENT_SCAFFOLD_CONTROL_SIGNING_KEY`), and the trusted control account. It does not require executor credentials. For the executor, separately require `AGENT_SCAFFOLD_AUTH_PUBLIC_KEY`, `AGENT_SCAFFOLD_RECORD_SECRET`, and `AGENT_SCAFFOLD_AUTH_REVALIDATOR`; the executor does not read the signing private key. Missing prerequisites make only the selected asset unavailable. Never generate production keys or set ACLs. The control plane, observer, policy and revalidator scripts must come from a verified trusted version and be protected against worker writes. The trusted account must not execute worker-writable scripts. Control-account and worker-account separation is the trust premise; same-account operation is mistake prevention only, not a cross-identity security boundary. Do not treat same-account file modes as isolation; on Windows mode and chmod do not implement owner/group/others ACLs. An `open('wx')` lock is creation-time exclusion, not an OS-enforced lease or a cross-account boundary; the lease is logical state under the trusted account.
6. The task recorder writes local records and can run manifest-declared commands. It requires no merge credentials. Installation does not execute those commands or grant merge or deployment authority. Records must stay in an ignored directory inside the target repository. Explain that write-path checks happen after execution, imported reports are not independent verification, and command logs may retain sensitive output.
7. Run only offline runtime tests in the project gate. Never run the observer, control plane, merge executor, or project task manifest commands as part of the offline gate. Run the installed control-plane test only in disposable Git repositories with a temporary control home and generated test keys; it must not contact the network or a real forge. When the executor was not selected, report only its full-chain integration cases as skipped/not-run; all control-plane cases must run. When both assets are selected, all full-chain cases must run. When the task recorder is selected, run its installed `scripts/checks/task-record.test.mjs` and an `init` / `run` / `status` smoke in a disposable Git repository using the installed CLI. Check the declared output and `status.done`; retain the command output as evidence.
8. Report each asset as installed, current, pending approval, or stopped on drift. Report host discovery, credentials, network, and persistent runtime separately.

## /setup skill <name>

1. Validate the name with `^[a-z0-9]+(-[a-z0-9]+)*$` and the length rule in `templates/SLOTS.md`.
2. Use `incubator/<name>` inside this scaffold; otherwise use `<project>/.agents/skills/<name>`.
3. Refuse an existing destination directory. Never merge into it.
4. Choose the requested variant, or ask once and default to the automatic variant.
5. Assemble the selected variant, remove assembly instructions, and apply the source stamp.
6. Report the destination, variant, and stamp.

## /setup verify

This subcommand installs the browser verification asset family from `templates/skill/verify/` into `.agents/skills/verify/`.

1. Require the base agent assets and a tracked, clean target repository before writing.
2. Refuse an existing `.agents/skills/verify/` directory; do not merge or overwrite a user's verification recipe.
3. Copy `SKILL.md`, `scripts/`, and `references/cases/`; do not copy `SLOTS.md`.
4. Replace `{{template-commit}}` in stamped files with the source commit reported by Common Start.
5. Require a CDP endpoint at run time. The installed driver may discover and inspect an existing browser page, but it never starts, stops, or closes the browser.
6. Keep every generated report under `.scratch/verify/<run-id>/`. Reject evidence paths that leave that root.
7. Run the installed driver's offline self-check if present. A missing browser is `blocked` or `unknown`, never `passed`.

## /setup plugin <name>

Use the same name and collision rules as skills. Create the three manifests in one operation. The plugin skill carries the stamp; JSON manifests remain comment-free.

## /setup validator

Read `templates/validator/SLOTS.md`, keep the validator disabled by default, and select checks from the target repository. A configured check with missing configuration fails closed. Run both `node scripts/validate.mjs` and `node --test scripts/checks/*.test.mjs` after assembly.

## /setup hooks

Read `templates/hooks/SLOTS.md`. Keep both project-side and host-side hooks disabled by default. Keep project shell files on LF, merge existing host configuration without replacement, and do not change `core.hooksPath` for the user. Smoke-test both planes before reporting success.

## Boundaries

Only write the current working tree. Do not push, rebase, amend, delete user data, alter credentials, or start background services. The template source is read-only. Re-init upgrades, graduation, runtime services, real merges, and external connector setup are outside this skill unless a separate approved path explicitly enables them.
