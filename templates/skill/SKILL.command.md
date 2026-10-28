---
name: {{skill-name}} # 1-64 characters; use ^[a-z0-9]+(-[a-z0-9]+)*$.
description: {{skill-description}} # English, 1-1024 characters; say what it does and when to use it.
disable-model-invocation: true # Command-only behavior; invoke through an explicit slash command.
argument-hint: "{{argument-hint}}" # English short hint for the expected arguments; remove when no arguments are needed.
---
<!-- scaffold-stamp: agent-scaffold/templates/skill/SKILL.command.md@{{template-commit}} -->
<!-- Assembly guide: this is the command-only skill variant. Rename it to SKILL.md during assembly. Replace all slots, then remove frontmatter comments and assembly-guide comments. Keep the stamp. -->

## When to use

<!-- Assembly guide: describe the human-triggered situations for this command. The model must not invoke it automatically. -->

{{when-to-use}}

## How to use

<!-- Assembly guide: describe the command workflow, argument handling, missing-argument behavior, and observable completion conditions. -->

{{how-to-use}}

## Boundaries

<!-- Assembly guide: state what the command does not do, when to ask the user, and how adjacent commands divide responsibility. -->

{{boundaries}}
