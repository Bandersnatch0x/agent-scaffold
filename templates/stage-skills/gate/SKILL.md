---
name: gate
description: "Gate a delivery on independent evidence: a revert test for behavior changes, a standards axis and a spec axis reviewed in separate contexts, and an explicit record of what was not run. Use before calling work done, before handing it to someone else, or when the same agent built and tested it. Not for writing the spec, cutting tickets, or fixing what the review finds."
---
<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/gate/SKILL.md@{{template-commit}} -->

# Gate

Answer one question: what evidence proves this is correct? This stage produces a verdict, not edits.

## When to use

- A delivery is about to be declared complete.
- A change is being handed off or merged.
- The builder and tester are the same context.

## How to use

先读取实现前固定的验收契约，按业务样例、不变量和反例设计验收，再查看实现；缺失契约或预期来源时返回 charter 补齐。不同模型或不同验证者身份本身不构成独立真值。

1. Run the full suite and read the complete log, not a truncated pipeline tail.
2. 对行为改动运行回退检验，新测试应在旧实现上因声称修复的行为失败；纯文案等不适用改动记录理由，不伪造失败证明。
3. Review the standards axis and spec axis in separate contexts.
4. Keep the two reports separate so correctness and style cannot average each other out.
5. Check conformance against every spec item, including out of scope.
6. 记录契约引用与版本、精确 head/base、运行标识、配方、环境及实际结果，使证据能够复现并对应本次提交。
7. 按要求 ID 逐项记录 passed、failed、unknown 或 not-run；通过项必须有证据引用，其他项说明原因。不得遗漏或缩减契约要求，也不得用整体测试全绿替代逐项证据。
8. Allow channels to disagree. A spec failure blocks even when tests and standards pass.

明确列出证据之间的矛盾和未覆盖项；交付前必需项的 failed、unknown 或 not-run 均阻止无条件通过。契约版本变化后，原证据不能直接沿用为新版本的通过结论。

按风险补充一种最小的缺陷敏感性检查：先从契约声明一个具体错误及应出现的失败，再选变异或有意缺陷注入检验测试能否抓住它。也可选择针对风险的性质、状态序列或真实运行观察，但必须说明这只检查行为，未证明测试能检出注入错误。已有回退检验覆盖该错误时可复用证据，不重复运行。

记录检查对象、预期与实际结果、证据、存活缺陷及未覆盖范围。存活缺陷须判定是否违反契约；违反则阻塞，等价或范围外须给理由，无法判定记为未知。纯文案等低风险改动可说明不适用。模型或算法证明只覆盖已声明假设与对象，必须另查它与实际实现的对应关系，不外推为整个产品正确。

按拷问定义的有效性规则复核成谱引用的风险接受记录及缓解措施证据；失效则返回原决策流程，不在验收现场代替有权者接受风险。

工程验收与业务效果分别出结论。按成谱安排保留交付后观察项的待观察状态、负责人、窗口和到期动作，不伪报为通过。

**Criterion.** Another person can reproduce the run and identify which evidence supports each verdict.

## When nobody is available

Run both axes in one context, keep reports separate, and mark the result as single-context rather than independent.

## Boundaries

- Do not fix findings; return them to build.
- Do not change the spec; return conflicts to charter.
- Do not decide release timing; that belongs to ship.
- Do not claim completion without fresh evidence.
