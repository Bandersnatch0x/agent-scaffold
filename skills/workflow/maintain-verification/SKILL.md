---
name: maintain-verification
description: Keep a project-local verification skill aligned with the product by checking each mapped feature against source and live behavior. Use after product changes; do not use it to create the skill or to replace feature tests.
---
<!-- scaffold-stamp: agent-scaffold/skills/workflow/maintain-verification/SKILL.md@{{template-commit}} -->

# Maintain Verification

## When to use

- A feature, route, command, or integration changed.
- A verification skill or its feature map may be stale or masking a regression.
- A periodic audit of the control path is due.

## How to use

1. Read `.agents/skills/verify-<app>/SKILL.md` and `features/README.md`, then enumerate every mapped feature. The feature map is the comparison baseline; do not substitute a fresh reading of the recipe.
2. Require five elements in every feature file: what the feature is, how a user reaches it, how to drive it, what observable end state proves it works, and known gotchas. Inspect the source that owns each claimed path: entry point, command, selector, route, and observable end state. A missing element is a map defect, not a documentation nicety.
3. Drive each mapped feature through its real entry point when the environment allows, and capture evidence under the run directory named by the skill.
4. Classify each mismatch into exactly one bucket and name the owning layer:
   - documentation drift: the map or recipe is stale and the product is correct;
   - tool failure: the harness, driver, or helper is broken;
   - environment limitation: the path cannot run in this environment;
   - product regression: the product no longer behaves as mapped.
5. Fix only the owning layer. Update the feature map when the product changed intentionally; never edit the product to make a stale map pass.
6. Report per feature: `passed`, `failed`, `blocked`, `unknown`, or `not-run`, plus coverage, gaps, cleanup, and residual risk. A missing environment is `blocked`, never `passed`.
7. Re-run the changed paths after every edit and record the new evidence at the same location as the old run.

## Boundaries

- Do not create the verification skill. `create-verification` generates and proves it; this skill maintains it.
- Use the same persistence policy as `create-verification`: the generated skill is a project asset. If it is kept local-only, say so and do not promise maintenance across sessions.
- Do not generate a second driver where the fixed browser asset from `/setup verify` already owns the surface.
- Do not edit the product to make a stale recipe pass.
- Do not mark an unavailable environment as passed.
- Do not treat a static feature list as evidence of reachable behavior.
- Do not leave the feature map unupdated after an intentional product change.
