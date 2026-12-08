<p align="right"><strong>English</strong> · <a href="README-zh.md">简体中文</a></p>

<h1 align="center">
  <img src="docs/agents/readme-banner.svg" alt="agent-scaffold" width="100%">
</h1>

<p align="center">
  <strong>Give an existing repository a shared way to work with agents.</strong><br>
  Assemble project rules, workflow skills, and checks from versioned templates.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#choose-your-assets">Asset guide</a> ·
  <a href="#evidence-and-limits">Evidence &amp; limits</a> ·
  <a href="#workflow">Workflow</a> ·
  <a href="README-zh.md">中文</a>
</p>

---

`agent-scaffold` adds agent assets to the repository you already have. It supplies templates and assembly instructions for a compatible agent host. Your application code and language stack remain project choices.

| Project context | Task workflow | Verification |
| --- | --- | --- |
| Rules, domain terms, and ticket conventions. | 29 native skills and stage skills. | Mechanical gates, assembly inspection, and optional browser verification. |
| [Agent templates](templates/agents/SLOTS.md) | [Capability matrix](skills/workflow/CAPABILITIES.json) | [A real assembly case](docs/agents/assembly-case.md) |

Existing authored files are not silently overwritten. Optional hooks and the validator start disabled. Runtime helpers default to read-only assets; the merge executor requires separate opt-in and control-plane credentials.

## Quick start

### 1. Make the setup skill available

You need Git, Node.js 24, and an agent host that can discover local skills. The installer and repository checks use built-in modules; no dependency installation is needed.

From this repository's root, run:

```sh
node scripts/install-skills.mjs
```

The [installer](scripts/install-skills.mjs) copies `setup` into your user-level `.agents/skills/` directory. It derives the template source from its own location and binds the installed copy to that source. You do not need to edit paths or create junctions. If your host discovers skills only from another directory, see the `--target` note below.

Check skill discovery in a **new session**. The installation output lists the actual source and destination; file installation alone does not prove host discovery.

### 2. Assemble the target repository

Open an agent session in your target project and invoke:

```text
/setup agents
```

This is an **agent-session command**, not a shell executable. The skill inventories the target, proposes project values, shows file collisions, and writes approved changes.

The assembly includes root rules, a thin `CLAUDE.md` reference, workflow and domain documents, the native workflow pack, and the stage skills. Assembled `.agents/skills/` assets ship with the target repository; other local process data remains ignored.

### 3. Check the result

Run the target project's confirmed gate, then check asset discovery in its host. The assembly report separates files written, host discovery, dependency readiness, and real runtime execution.

> A file on disk is not proof that the host can use it. A green mechanical gate is not a real agent-session acceptance test.

**State map**

| State | Proven by | Not proven |
| --- | --- | --- |
| Files written | The assembly report's file list and hashes | Host discovery |
| Host discovery | The entry skill loads in a new session | Correct skill behavior |
| Dependency readiness | The target gate exits 0 | Real agent work |
| Real run | One real task's observable result | Any unrun path |

**Failure exits**

- Installer conflict (different content, extra files, or an existing link): report the conflict and stop; there is no force-overwrite.
- Source branch is not `main`, or the source has uncommitted changes: assembly stops for confirmation and stamps the actual commit with `+dirty`.
- Gate red: report dirty inventory, a missing slot value, or missing configuration as found; never relabel red as green.

<details>
<summary><strong>Preview, other skill directories, and optional stage skills</strong></summary>

Preview the plan without creating files:

```sh
node scripts/install-skills.mjs --dry-run
```

For a host that discovers skills only from a different directory, pass that directory as an absolute path; `~` is expanded, but placeholders are not:

```sh
node scripts/install-skills.mjs --target "$HOME/.claude/skills"
```

`.agents/skills/` is this scaffold's canonical personal root. Hosts that scan only `~/.claude/skills/` must install there with `--target` (or keep a link) or the skill will not be discovered.

`/setup agents` already copies the stage skills into the target project. To make those commands available globally as well:

```sh
node scripts/install-skills.mjs --stages
```

The installer checks the whole batch before writing. Identical contents are skipped; differing files, extra files, or existing skill links stop installation with a conflict. There is no force-overwrite option.

These are copies, not live links. Keep the template source in place. After source updates, rerun the preview and review any conflicts. The installer does not upgrade assets already assembled into a project or perform the project-specific assembly itself.

If you installed with an older junction-based setup, remove only the verified junction itself before reinstalling. Never remove its target, which may be the template source or an original skill directory. On Windows, prefer `Remove-Item <junction>` without `-Recurse` for a link. If the old `.claude/skills/` junction pointed at `.agents/skills/<name>/`, reinstalling the real copy there keeps the link path usable.

</details>

## Choose your assets

Start with `/setup agents`. Add the other families when the target project needs them. The [setup skill](skills/setup/SKILL.md) defines every stage command.

| Command | What it assembles | Activation boundary |
| --- | --- | --- |
| `/setup agents` | Project rules, documents, native workflow pack, and stage skills. | Proposes values and reviews collisions before writing. |
| `/setup validator` | A mechanical validator and selected checks. | Disabled by default; configure, then run the gate and self-tests. |
| `/setup hooks` | Project and host hook assets. | Disabled by default; merges configuration without setting `core.hooksPath` automatically. |
| `/setup verify` | Browser verification skill, cases, and CDP driver. | Connects to an existing browser; evidence stays under `.scratch/verify/`. |
| `/setup runtime` | Authorization evaluator and platform observer. | Read-only by default; the merge executor needs explicit opt-in, keys, and revalidation. |
| `/setup skill <name>` | One skill skeleton. | Creates the selected skill asset. |
| `/setup plugin <name>` | Plugin manifests and a skill directory. | Creates the selected plugin skeleton. |

The native pack covers routing, research, architecture, diagnosis, implementation support, review, writing, and context recovery. It is self-contained and does not download an external workflow package. Native skill files use English; target governance documents can use the project's chosen language.

### Assembling into an existing project

When `AGENTS.md`, `CLAUDE.md`, or earlier assembled documents already exist, `/setup agents` treats each file as one of five states: new, current, stale (an old source stamp reports a diff and stops), dirty (a `+dirty` stamp needs a new approved diff), or collision (authored or untracked files get an absorbed/unabsorbed draft, and nothing is written until each file is approved). A dirty tracked file, or an untracked file at a destination path, stops the tracked-clean gate before any write.

`node scripts/check-assembly.mjs <target-project>` compares stamped sections read-only: exit `1` means drift, exit `2` means the stamped source cannot be read. It does not modify the target.

A disposable-clone test exercised the four stop states with zero assembly writes; assembly into a project with authored files was not run.

### Runtime assets

`/setup runtime` installs the read-only authorization evaluator and platform observer by default. The control plane, merge executor, and task recorder are separate opt-ins; the executor also needs its own opt-in, keys outside the repository, and revalidation. Selecting one never selects another, and installing enables none of them.

Run only the offline runtime tests in the project gate. Never run the observer, control plane, merge executor, or task-record manifest commands as part of the gate. Event intake follows [task-events](docs/agents/task-events.md).

A disposable-clone test installed the read-only assets, passed their offline tests, and confirmed a read-only `gh run list` check; executor and merge paths were not run.

## Evidence and limits

The [capability matrix](skills/workflow/CAPABILITIES.json) separates **implementation**, **discovery**, **dependencies**, **runtime**, and **evidence**. Counts describe assets and capability records, not successful deployments.

| Available in this repository | Runtime boundary |
| --- | --- |
| 29 native workflow skills | Asset discovery is recorded; runtime is `not-run`. |
| Stage skills | Assembly sources exist; discovery and runtime are `not-run` in the matrix. |
| One partial browser verification driver | Provides a CDP connection and recipe runner; runtime is `not-run`. |
| Four host-dependent capabilities | Remote event intake, background wakeup, remote merge, and persistent orchestration require host support. Runtime is `not-run`. |

**None of the matrix entries currently claim `runtime: passed`.** An asset path, a discovery result, or a passing gate must not be presented as that claim.

### A failure you can trace

The [self-hosted assembly case](docs/agents/assembly-case.md) follows a real source-stamp bug through historical commits and reproducible checks:

```text
Old parser          Parser fixed         Source stamp corrected
4 reported drifts → 1 source fault      → 5 section checks pass
```

Content inspection still found three differences in that historical snapshot. The case keeps that result visible and marks fresh-session behavior as unverified.

## Workflow

Assembly checks the source version, inventories the target, proposes values, reviews collisions, writes approved assets with source stamps, and runs the target gate. A collision produces a draft with absorbed and unabsorbed items. A failed gate remains a failed result in the report.

```text
templates → target inventory → approved assembly → target gate → evidence report
```

Tasks follow seven stages, with `ship` handling closeout after acceptance:

```text
route → map when needed → question → spec → tickets → implement → accept
                                                                  ↓
                                                            ship closeout
```

The route adapts to the task. Read-only questions can end after research; diagnosed bugs can enter implementation. Stages do not grant merge, deployment, deletion, or external-message permission.

<details>
<summary><strong>The seven stages and their exit evidence</strong></summary>

| Stage | Skill | Exit evidence |
| --- | --- | --- |
| Route | `agent-workflow` | The next stage and its inputs are stated. |
| Map | [chart](templates/stage-skills/chart/SKILL.md) | Child tickets are resolved and decisions are recorded. |
| Question | [drill](templates/stage-skills/drill/SKILL.md) | No unresolved hard stops remain for this work; decisions and terms are recorded. |
| Spec | [charter](templates/stage-skills/charter/SKILL.md) | The authoritative specification is published to the remote issue tracker. |
| Tickets | [slice](templates/stage-skills/slice/SKILL.md) | Independently verifiable tickets have acceptance behavior and blocking edges. |
| Implement | [build](templates/stage-skills/build/SKILL.md) | The agreed gate passes and full logs are available. |
| Accept | [gate](templates/stage-skills/gate/SKILL.md) | Findings have dispositions, specification conflicts are handled, and the result is registered. |

[ship](templates/stage-skills/ship/SKILL.md) records release order, rollback, handoff, and lessons. It is not an eighth stage.

Read the [development workflow](docs/agents/dev-workflow.md) for stage exits and the [execution recipes](docs/agents/execution.md) for runtime contracts. In this repository, development tickets live under `.agents/`; specifications and maps stay on the remote issue tracker.

</details>

## Development checks

Repository checks use built-in modules. CI selects Node.js 24. Run the narrow checks first, then the full gate and assembly path:

```powershell
node scripts/validate.mjs --quick
node --test scripts/checks/*.test.mjs
node --test templates/validator/checks/*.test.mjs
node scripts/validate.mjs
node scripts/dogfood.mjs $(git rev-parse --short HEAD)
git diff --check
```

| Tool | What the result establishes |
| --- | --- |
| `validate.mjs` | Template consistency, ownership, stamps, slots, text and skill shape, and checker health. Default mode includes checker self-tests. |
| `validate.mjs --list` | The actual check list, categories, corpus floors, and source files. |
| `dogfood.mjs` | Mechanical assembly behavior in a temporary target repository. |
| `check-assembly.mjs <target-project>` | A read-only section comparison of stamped assets; `--content` adds content comparison. It does not upgrade the target. |

These tools do not establish real host discovery, external authentication, or end-to-end agent behavior.

## Find your way around

| Path | Responsibility |
| --- | --- |
| [templates/](templates/) | Assembly sources for rules, skills, validators, hooks, and runtime helpers. |
| [skills/setup/](skills/setup/) | The assembly entry point. |
| [scripts/install-skills.mjs](scripts/install-skills.mjs) | Local installation of setup and optional global stage skills. |
| [skills/workflow/](skills/workflow/) | The native workflow router, leaf skills, and capability matrix. |
| [templates/stage-skills/](templates/stage-skills/) | Project stage skills. |
| [docs/agents/](docs/agents/) | This repository's assembled documents, usage cases, and README illustration. |
| [scripts/](scripts/) | Checks, assembly inspection, and runtime implementations. |
| `.agents/` | Fully local process data, ignored by this repository. In an assembled target repository, the `.agents/skills/` subtree is an assembly asset and ships with that target repository. |

Templates are the assembly source; this repository's assembled instances are checked against their declared source relationships. Application starters and language-specific project templates are outside this repository's scope.

## Acknowledgements

Workflow ideas draw on [mattpocock/skills](https://github.com/mattpocock/skills) and [pstack](https://github.com/cursor/plugins/tree/main/pstack). README navigation and information hierarchy draw on [Best-README-Template](https://github.com/othneildrew/Best-README-Template) and [awesome-readme](https://github.com/matiassingers/awesome-readme).

The implementation, wording, and banner are authored for this repository. References credit ideas; they are not installed dependencies.
