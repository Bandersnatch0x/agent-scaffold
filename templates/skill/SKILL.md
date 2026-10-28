---
name: {{skill-name}} # 1-64 characters; use ^[a-z0-9]+(-[a-z0-9]+)*$.
description: {{skill-description}} # English, 1-1024 characters; say what it does, when to use it, and what adjacent skill it excludes.
---
<!-- scaffold-stamp: agent-scaffold/templates/skill/SKILL.md@{{template-commit}} -->
<!-- Assembly guide: this is the automatic-invocation skill variant. Rename the selected variant to SKILL.md during assembly. Replace all slots, then remove frontmatter comments and all assembly-guide comments. Keep the stamp. The skill directory name must match name. Create scripts/, references/, and assets/ only when needed. -->
<!-- Assembly guide (resources): keep only always-read material here. Move branch-specific procedures, templates, and tables into references/ and name the relative path and loading condition. Put executable helpers in scripts/ and media in assets/. -->

## When to use

<!-- Assembly guide: write 1-3 concrete trigger situations. Make them more specific than description. Route neighboring cases to Boundaries. -->

{{when-to-use}}

## How to use

<!-- Assembly guide: write the executable workflow. Every step needs an observable completion condition. Use relative paths for resource files. -->

{{how-to-use}}

## Boundaries

<!-- Assembly guide: state what this skill does not do, when to ask the user, and how adjacent skills or workflows own the remaining work. -->

{{boundaries}}
