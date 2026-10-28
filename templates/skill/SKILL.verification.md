---
name: {{skill-name}} # 1-64 characters; use ^[a-z0-9]+(-[a-z0-9]+)*$.
description: {{skill-description}} # English, 1-1024 characters; state what is verified and when, and name adjacent skills it does not replace.
---
<!-- scaffold-stamp: agent-scaffold/templates/skill/SKILL.verification.md@{{template-commit}} -->
<!-- Assembly guide: this is the verification-only skill variant. Turn live-system verification into a repeatable asset. Rename it to SKILL.md during assembly. Replace all slots, then remove comments. Keep the stamp. Put feature maps and cases in references/ and drivers in scripts/. -->

## When to use

<!-- Assembly guide: name the system under test and triggers such as release verification, regression checks, or taking over another person's change. This skill verifies; it does not edit the system. -->

{{when-to-use}}

## How to use

### Start

<!-- Assembly guide: give the startup flow and readiness condition. -->

{{verify-launch}}

### Check the environment

<!-- Assembly guide: list versions, credentials, ports, switches, and handling for missing prerequisites. -->

{{verify-doctor}}

### Drive

<!-- Assembly guide: follow the feature map in references/ through real user paths and observable outcomes. -->

{{verify-drive}}

### Collect evidence

<!-- Assembly guide: state how evidence is saved and independently checked. -->

{{verify-evidence}}

### Clean up

<!-- Assembly guide: state cleanup actions and the three-state report. -->

{{verify-cleanup}}

## Feature map

<!-- Assembly guide: create one file per feature under references/. Use an index only when there are multiple feature files. Each feature file has sub-features, user entry path, driving steps, and known traps. -->

{{feature-map}}

## Boundaries

<!-- Assembly guide: drive and observe only. Never edit product code. Report regressions; do not fix them in place. -->

{{boundaries}}
