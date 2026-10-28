---
name: {{skill-name}} # 1-64 characters; use ^[a-z0-9]+(-[a-z0-9]+)*$.
description: {{skill-description}} # English, 1-1024 characters; state what is reviewed and when, and name adjacent skills it does not replace.
---
<!-- scaffold-stamp: agent-scaffold/templates/skill/SKILL.review.md@{{template-commit}} -->
<!-- Assembly guide: this is the review-only skill variant. Compare against a citable standard and report findings without editing. Rename it to SKILL.md during assembly. Replace all slots, then remove comments. Keep the stamp. Put long standards in references/. -->

## When to use

<!-- Assembly guide: name review triggers such as pre-commit review, change review, or suspected regression. This skill judges; it does not fix. -->

{{when-to-use}}

## How to use

### Establish the basis

<!-- Assembly guide: state the specification, standard, or baseline and the citable criteria. -->

{{review-basis}}

### Judge each item

<!-- Assembly guide: classify every criterion as pass, fail, or not applicable. Cite exact locations for failures. -->

{{review-check}}

### Bucket findings

<!-- Assembly guide: use the target standard's disposition buckets and explain each bucket. Do not leave findings uncategorized. -->

{{review-buckets}}

### Hand off

<!-- Assembly guide: deliver findings only. Do not edit automatically. Make every finding directly locatable. -->

{{review-handoff}}

## Review standard

<!-- Assembly guide: embed short standards here or move long standards to references/ and state when to read them. Cite values, not memory. -->

{{review-standards}}

## Boundaries

<!-- Assembly guide: report, do not fix. Escalate specification conflicts. Record considered-but-rejected options explicitly. -->

{{boundaries}}
