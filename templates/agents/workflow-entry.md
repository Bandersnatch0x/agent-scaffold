---
name: agent-workflow
description: Route coding work through the repository's native investigation, design, implementation, review, and acceptance skills.
---
<!-- scaffold-stamp: agent-scaffold/templates/agents/workflow-entry.md@{{template-commit}} -->

# Native Project Workflow Entry

Read the project root rules, the current stage exit, ticket constraints, and acceptance constraints before acting. Then route the task through the native workflow pack and load only the leaf skill required by the current branch.

- Ambiguous requirements go to `drill`; settled requirements go to `charter`, then `slice`.
- Bugs go through diagnosis and a behavior-first test; structural changes go through architecture and blast-radius analysis.
- Implementation goes to `build`; review goes to the acceptance stage and independent challenge when risk is material.
- Preserve project authorization, commit history, ticket authority, and acceptance gates. This entry does not grant merge, deployment, deletion, or external-message permission.
- Read-only investigation does not modify the product or start services. A failed dispatch is not independent review.
- Report capability readiness, host discovery, dependency readiness, and real execution separately.
