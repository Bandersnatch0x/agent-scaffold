# Graduation Checklist: Skeleton to Production Skill Repository

This is an operations manual, not an assembly template. Its parameters are `{{skills-repo-local}}`, `{{skills-repo-remote}}`, and `{{bucket}}`. `{{skill-name}}` represents the actual skill name during execution. This file stays in the scaffold and is not assembled.

Applicable to a skill assembled by this repository and matured at its creation site.

## 0. Graduation gate

- [ ] Frontmatter passes: `name` matches `^[a-z0-9]+(-[a-z0-9]+)*$`, is at most 64 characters, and `description` is English and at most 1024 characters.
- [ ] The body has real When to use, How to use, and Boundaries sections; no slots or assembly-guide comments remain.
- [ ] At least one real-session verification succeeded.
- [ ] All relative references in scripts/, references/, and assets/ resolve.

## 1. Choose a bucket

Production skills live under `skills/<bucket>/<skill-name>/`. Use an existing bucket or create one. Bucket names follow the skill-name pattern.

## 2. Move the files

```bash
SRC=<skill directory at its creation site>
DST="{{skills-repo-local}}/skills/{{bucket}}/{{skill-name}}"
mkdir -p "$DST" && cp -r "$SRC"/. "$DST"
```

Move `SKILL.md` and any existing scripts/, references/, or assets/. Remove the scaffold stamp from the production `SKILL.md` after migration.

## 3. Register the skill

Add `./skills/{{bucket}}/{{skill-name}}` to the production repository's plugin manifest. Keep any compatibility mirror semantically identical and validate each JSON file.

## 4. Refresh discovery links

Keep the production repository as the source of truth. Link `~/.agents/skills/{{skill-name}}` to the production directory and link `~/.claude/skills/{{skill-name}}` to the first link. Verify both paths are readable. If a host does not discover junctions, replace them with entity copies and record the reason.

## 5. Leave provenance

Remove the creation-site copy to prevent double loading and drift. Record `{{skill-name}} graduated to agent-skills:skills/{{bucket}}/{{skill-name}}` in the creation-site agent notes or commit message.

## 6. Commit and verify

Commit the production skill and manifest, then push according to the production repository's policy. Start a fresh session, trigger the skill, and verify the discovery list and behavior.

For command-only skills, prefer a non-interactive host mode from a temporary discovery directory. Treat exit code and raw output as evidence. If no non-interactive host mode exists, run one real session and record that limitation.
