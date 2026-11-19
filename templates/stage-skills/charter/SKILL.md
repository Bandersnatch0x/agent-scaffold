---
name: charter
description: "Turn an already-settled requirement into a written spec a fresh session can execute: problem, solution, user stories, implementation decisions, testing seams, out of scope, further notes. Use after the tradeoffs are settled and before tickets exist. Not for gathering requirements, and not for cutting tickets."
---
<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/charter/SKILL.md@{{template-commit}} -->

# Charter

The requirement is aligned, but its place in the existing system is not explicit. Turn what is wanted into where it belongs, how it is observed, and what is excluded.

## When to use

- Decisions are settled but no executable, verifiable spec exists.
- The change crosses modules or sessions and chat history would lose context.
- One decision is being implemented independently at multiple layers.

## How to use

1. Synthesize; do not interview again. Return missing decisions instead of inventing them.
2. Read existing authorities: decision records, glossary, and related specs. Resolve conflicts explicitly.
3. Use glossary terms consistently.
4. Choose the public test seam before writing the solution. Prefer one existing seam.
5. Confirm the seam before treating it as final.
6. Write problem, solution, user stories, implementation decisions, testing decisions, out of scope, and further notes.
7. Keep testing decisions and out of scope as separate sections.
8. End with tickets that a fresh executor can take without another verbal translation.

实现前在既有规格中固定验收契约：记录需求来源、版本及稳定的要求 ID；每项写明可观察的业务样例、不变量、反例和仍待确认的未知项。不适用的不变量或反例须标明原因。

预期结果须来自已确认的需求、领域约束或独立参照，不能从待验实现反推。契约引用、内容摘要及要求清单供后续验收绑定；变更预期须回到原有裁决流程，不能由实现者随代码一起改成通过。

引用拷问阶段的既有风险接受记录及其版本，说明本规格受哪些适用约束影响，不复制另一份裁决。风险尚未有效接受时返回原决策流程，只推进不依赖它的部分。

涉及业务效果的要求写明指标、数据来源、目标、观察窗口、负责人和到期动作。实现前区分交付前必需验收项与交付后观察项，后者保留待观察状态和复核安排；不能为获得通过而临时把失败项改成观察项。

**Criterion.** A person who did not join the discussion can name the layers to change, where to observe the result, and what is explicitly not done.

## When nobody is available

Mark every unconfirmed seam as `unconfirmed seam`. Downstream acceptance cannot exceed conditional pass until a person confirms it.

## Boundaries

- Do not interview; return decisions to drill.
- Do not cut tickets or estimate work; that belongs to slice.
- Do not define release order or rollback; that belongs to ship.
