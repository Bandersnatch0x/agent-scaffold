---
name: drill
description: "Resolve a requirement's goal, scope and tradeoffs within the project's authorization and decision process, then stop before code. Use when a request arrives as one sentence, when two readers could implement it differently, or when a plan needs stress-testing before build. Not for requirements whose decisions are already settled, and not for writing the spec itself."
---
<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/drill/SKILL.md@{{template-commit}} -->

# Drill

Turn a one-sentence request into explicit decisions, then stop. This stage answers whether everyone understands the same problem.

## When to use

- The request is one sentence and different people could act on different interpretations.
- The same sentence could produce different observable behavior.
- The choice affects permission, money, privacy, compatibility, or migration risk.

## How to use

1. Scan the repository before asking. Find affected modules, existing rules, and contradictions.
2. 已有材料仍支持多种问题解释时，先列会导致不同实现的候选问题，为各解释给出判别证据；缺证据则写最小待查项，再展开方案分支。已有证据足以确定问题时直接沿用，不凑候选数或访谈数。Draw a decision tree. Each branch must change behavior or risk; order branches by dependency.
3. 只向用户提出仍需其裁决的分支，按项目裁决批次处理；等待期间继续不依赖该裁决的工作。
4. Include a recommendation and reason with each question. The user should only need to accept or reject it.
5. 事实自行查证；已授权的可逆取舍记录理由与替代方案，授权外的产品方向和人工硬门交有权者裁决。
6. Record each decision as a checkable sentence, not an adjective.
7. 未决硬门阻止依赖它的方案、票据和实现，不阻塞无关工作；本阶段不写代码。
8. Close with the goal, scope, confirmed decisions, unresolved items, and explicit non-goals.

## 重大风险接受记录

在项目既有决策落点记录，不另建权威账本。记录包含风险情景、影响对象与后果、证据及反证、替代方案、缓解措施及残余风险、裁决状态、接受者及权限依据、适用范围、有效期限、重审触发条件和裁决来源。代理负责整理证据与建议，重大风险由有权限的人明确接受；测试全绿与代理自报均不能代替接受。

未决、拒绝、过期、越权或关键前提变化的记录不能作为有效接受。触发重审后返回原决策流程，仅阻塞依赖该接受的工作；范围、期限和前提仍有效的既有裁决无需重复索取。风险接受不授予合并、部署等执行权限，也不能将失败或缺证据的验收项改为通过。

**Criterion.** Every confirmed branch can be expressed as Given/When/Then.

## When nobody is available

授权内可逆选择可按项目自主规则继续，记录依据。其余缺失裁决记录为问题、暂定假设和理由，明确未经有权者确认；依赖它的工作不能将其当作已确认裁决。

## Boundaries

- Do not design the technical solution; that belongs to charter.
- Do not split implementation work; that belongs to slice.
- Do not repeat an interview for a requirement that is already aligned.
