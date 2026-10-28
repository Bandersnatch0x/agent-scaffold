# Legacy External Workflow Package Compatibility

This reference is only for checking an already-installed legacy package. The default `/setup agents` path uses the native workflow pack and does not download, install, or depend on this package. It does not start services, connectors, or real merges.

## Source

Read the unique `[workflow-source]` reference and `workflow-package` JSON block from the template source README. Require a full commit SHA, safe package names, and package-relative paths. Stop on missing, duplicate, malformed, or conflicting metadata.

Derive these paths from the configured local process directory:

- Package: `<local>/<package>/`
- Discovery: `.agents/skills/<package>/`
- Project entry: `.agents/skills/<entryName>/SKILL.md`
- Receipt: `<local>/<package>-installation.json`

Resolve every path under the target project. Reject absolute paths, traversal, broken links, and targets that escape the project.

## Inventory

Before downloading, check the package directory, receipt, project entry, discovery links, and ignore rules.

- Matching fixed version, hashes, entry, discovery, and ignore rules: report ready without writing or downloading.
- Missing package pieces: prepare only missing pieces.
- Existing foreign or modified content: report the diff and stop.
- Missing or incomplete receipt: do not infer success from directory presence.
- Conflicting paths or links: stop without deleting or renaming user content.

## Prepare

Prefer a verified cache for the same source and commit. Otherwise use the host installation or Git capability to obtain the fixed commit. Do not substitute a branch tip, empty package, or a different source when offline.

Copy only tracked source files. Keep the package license, router, agents, automations, documentation, and scripts. Do not copy `.git`, caches, dependencies, development artifacts, or secrets. Do not rewrite upstream text or model names.

Dependencies are separate from package files. Install only in the package working directory, using the lockfile and disabled lifecycle scripts. Record runtime versions, dependency paths, lockfile hashes, and the exact offline verification command.

## Publish and Recover

Before writing, list every new or changed path, including the receipt, entry, links, and ignore rules. Record expected source hashes with an `installing` receipt. Publish the project entry only after the package and hashes are verified. Mark the receipt `complete` only after all checks finish.

Container-directory discovery is not verified by this repository. New installs should use individually verified skill links. A target host may choose a container link only after a real new-session discovery check records host version, target path, and the discovered skill set.

On interruption, restore only missing paths proven to belong to the installation receipt. Stop on any byte mismatch. Do not report incomplete installation as success.

## Acceptance

Report these layers separately:

- Package completeness and fixed-source hashes.
- Project entry content and hash.
- Host discovery and the exact discovered skill set.
- Repeat-run zero-write behavior.
- Dependencies, type checks, package tests, runtime control, and persistent operation.
- Unverified items and the evidence that would be needed.

A package being present does not prove that its runner, connector, background process, or merge executor is enabled.
