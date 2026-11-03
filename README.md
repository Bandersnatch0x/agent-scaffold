# agent-scaffold

English | [中文](README-zh.md)

`agent-scaffold` assembles agent assets into an existing project. It provides project rules, a seven-stage development workflow, stage skills, a native workflow pack, validators, hooks, and optional runtime helpers.

The repository owns assembly. It does not provide language starter projects, application code templates, or a third-party workflow package.

## What it provides

### Project assembly

Run `/setup agents` in a target project to assemble:

- `AGENTS.md` with the project rules.
- A thin `CLAUDE.md` reference.
- Workflow, ticket, domain, and execution documents.
- Seven stage skills for planning, implementation, acceptance, and delivery closeout.
- The native workflow pack under `.agents/skills/agent-workflow/`.
- A local ignore rule for process artifacts and assembled local-plane assets.

Run `/setup runtime` separately when the target project needs runtime helpers. Read-only authorization evaluation and platform observation are installed by default. The remote-writing merge executor requires explicit opt-in and its required credentials.

Run `/setup skill <name>` or `/setup plugin <name>` to assemble one skill or plugin skeleton.

Run `/setup verify` to assemble the browser verification skill and CDP driver. It connects only to an existing browser and writes evidence under `.scratch/verify/`.

| Command | Additional assets and activation boundary |
| --- | --- |
| `/setup validator` | Assemble the validator and checks selected for the target project. Keep it disabled until configuration is complete, then run its gate and self-tests. |
| `/setup hooks` | Assemble project and host hook assets. Hooks are disabled by default. Existing configuration is merged, and `core.hooksPath` is not changed automatically. |
| `/setup verify` | Assemble the browser verification skill and CDP driver. Evidence stays under `.scratch/verify/`. |

These are agent-session commands, not standalone shell executables. See the [setup skill](skills/setup/SKILL.md) for all seven subcommands and their write boundaries.

### Native workflow pack

The native pack is self-contained. It does not download or load an external workflow package.

It contains 27 English skills for the following work:

- Task routing, with requirement clarification delegated to the `drill` stage skill.
- Repository walkthroughs, research, and design rationale.
- Architecture, alternative designs, and domain modeling.
- Bug diagnosis, test-first fixes, refactoring, and performance measurement.
- Code review, pull request closeout, blast-radius analysis, and adversarial review.
- Prototyping, large-task planning, parallel work, and decision trails.
- Context recovery, retrospective closeout, recurring-error correction, and verification recipe maintenance.
- Technical explanation, technical writing, and plain engineering prose.

The [capability matrix](skills/workflow/CAPABILITIES.json) records 27 native skills, seven project stage skills, four `host-dependent` capabilities, and one partial browser verification driver. Each entry separates implementation ownership from discovery, dependency, runtime, and evidence states. An asset path or `discovery: verified` entry does not prove that a user-facing capability works. Only `runtime: passed` is a runtime success claim.

### Mechanical gates

The repository checks the assets that it owns.

- `node scripts/validate.mjs` runs the delivery gate.
- `node scripts/validate.mjs --quick` runs the gate without nested checker self-tests.
- `node scripts/validate.mjs --list` lists each check's category, corpus floor, and source file.
- `node scripts/dogfood.mjs $(git rev-parse --short HEAD)` assembles a temporary target and exercises the assembly path.
- `node scripts/check-assembly.mjs <target-project>` checks an assembled project without modifying it.

Assembly inspection compares sections by default. Add `--content` for a content-level comparison. Inspection does not upgrade the target project.

The gate checks template drift, file ownership, stamps, slot registries, forbidden names, text shape, skill shape, native workflow completeness, and checker health.

## Workflow

The project workflow has seven stages. The stages control uncertainty and evidence. They do not grant merge, deployment, deletion, or external-message permission.

| Stage | Skill | Purpose | Exit evidence |
| --- | --- | --- | --- |
| Route | `agent-workflow` | Choose the smallest workflow branch. | The next stage and its inputs are stated. |
| Map | `chart` | Split work that exceeds one session into a map, child tickets, and blocking edges. | Child tickets are resolved and decisions are recorded. |
| Question | `drill` | Check the goal, constraints, authority, and unresolved hard stops. | No unresolved hard stops remain for this work. Decisions and terms are recorded. |
| Spec | `charter` | Turn the settled decision into an authoritative specification. | The specification is published to the project's ticket backend. |
| Tickets | `slice` | Cut the specification into independently verifiable vertical slices. | Tickets have acceptance behavior and blocking edges. |
| Implement | `build` | Build one approved slice through a short verification loop. | The agreed gate passes and full logs are available. |
| Accept | `gate` | Run the full suite, review standards and specification fit, and check the implementation against the specification. | Findings have dispositions, no specification conflicts remain unhandled, and the result is registered. |

`ship` is the post-acceptance closeout skill. It records release order, rollback, handoff, and lessons without adding an eighth workflow stage.

The [development workflow](docs/agents/dev-workflow.md) defines stage exits. The [execution recipes](docs/agents/execution.md) define task-specific procedures and runtime contracts.

### Assembly flow

```text
template source
    -> source branch and clean-state check
    -> target inventory and slot proposals
    -> collision and dirty-stamp review
    -> approved file assembly
    -> stamps, native pack, and stage skills
    -> target project gate
    -> assembly report and residual risks
```

Assembly is conservative by design.

1. The source branch, commit, and dirty state are reported first.
2. Existing tracked files must be clean before an assembly write.
3. Existing authored files are not silently overwritten.
4. Collisions produce a draft with absorbed and unabsorbed items.
5. Stamped assets retain their source commit. Comment-free plugin JSON manifests use the bundled skill's stamp.
6. The target gate runs after the write. A red result stays red in the report.

### Task flow

```text
question
  -> route
  -> map when the work is too large for one session
  -> question or spec
  -> tickets
  -> implement
  -> accept
  -> ship closeout
```

The route is not rigid. A bug can enter implementation after diagnosis. A read-only question can stop after research. A design that fails during implementation returns to architecture instead of gaining another patch layer.

## Quick start

### Mount the setup skill on Windows

Keep the template source at `D:\code_space\agent-scaffold`, the path currently read by the setup skill. Use a clean working tree on `main`. Mount the setup skill with a junction only when the destination does not already exist.

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\setup" -Target "D:\code_space\agent-scaffold\skills\setup"
New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"
```

Add a third host only when it is needed.

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.codex\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"
```

Check discovery in a new session. If the host cannot follow a junction, remove only the verified junction, not its target, and use a regular directory copy from the same source. Source updates reach junctions directly; copies need an explicit refresh. Neither method automatically upgrades assets already assembled into a project.

### Mount the stage skills on Windows

The seven stage skills live under `templates/stage-skills/`. Mount them when a local session needs the global stage commands.

```powershell
foreach ($n in 'chart','drill','charter','slice','build','gate','ship') {
  $t = "D:\code_space\agent-scaffold\templates\stage-skills\$n"
  New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\$n" -Target $t
  New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\$n" -Target "$env:USERPROFILE\.agents\skills\$n"
}
```

`/setup agents` copies the same seven skills into the target project's `.agents/skills/` directory, so target projects do not need this global mount.

### Assemble a target project

In the target project, run `/setup agents`. The skill reads the target repository, proposes slot values, shows collisions, and writes only approved changes.

Then run the target project's confirmed gate. The assembly report must distinguish installed files, host discovery, credentials, network access, and real runtime execution.

### Add runtime helpers

Run `/setup runtime` only after the base agent assets are ready. The default installation is read-only. Enable the merge executor only when the target project has the required control-plane keys and explicit authorization.

## Repository layout

| Path | Role |
| --- | --- |
| `templates/` | Assembly templates for rules, stage skills, validators, hooks, and runtime helpers. |
| `skills/setup/` | The `/setup` assembly skill. |
| `skills/workflow/` | The native workflow router, English leaf skills, and capability matrix. |
| `templates/stage-skills/` | The seven project stage skills copied by `/setup agents`. |
| `templates/runtime/` | Runtime helper templates and their checks. |
| `docs/agents/` | The repository's own workflow, ticket, domain, and execution documents. |
| `scripts/` | Validators, checks, dogfood, assembly inspection, and runtime implementations. |
| `.agents/` | Local process data. It is ignored and is not a project source of truth. |

`templates/` is the assembly source. `docs/agents/` is this repository's own assembled instance. The gate checks their declared relationship.

## Language and ownership

Native `SKILL.md` files and skill templates use English for routing and execution. Project governance documents may use the target project's selected language. Machine-facing fields, frontmatter, paths, and identifiers remain English.

The project owns assembly behavior and first-party workflow assets. Finished skills belong in the separate finished-skill repository. This repository does not copy or depend on an external workflow package.

## Development checks

Run the narrow check first, then the full gate and assembly check before delivery.

```powershell
node scripts/validate.mjs --quick
node --test scripts/checks/*.test.mjs
node --test templates/validator/checks/*.test.mjs
node scripts/validate.mjs
node scripts/dogfood.mjs $(git rev-parse --short HEAD)
git diff --check
```

These PowerShell commands require Git and Node.js. CI uses Node.js 24. No dependency installation is needed for the repository's checks.

The full gate and dogfood provide mechanical delivery evidence, not a real agent-session acceptance test. Do not report a host-dependent capability as verified unless the target host and the real user path were exercised.

## Acknowledgements

The workflow design in this repository was informed by ideas from:

- [mattpocock/skills](https://github.com/mattpocock/skills) (MIT) — skill organization and invocation mechanics.
- [pstack](https://github.com/cursor/plugins/tree/main/pstack) — workflow routing and review mechanisms.

All implementations here are independently written in this repository's own wording and scale. External product names appear only in this section, as permitted by the external-name boundary in `AGENTS.md`.
