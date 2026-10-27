---
name: delivery-closeout
description: "Close out a verified change: an ordered release plan with a rollback path, a handoff document written for a fresh session, and the lessons worth keeping. Use after acceptance passes and before the work is merged, released, or handed to someone else, and mid-task when work spans sessions. Not for verifying the work, and not for deciding whether to merge."
---
<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/delivery-closeout/SKILL.md@{{template-commit}} -->

# 交付沉淀

代码合并了不等于交付完成。这一站管三样东西:发布怎么走、下一个人怎么接、什么值得留下。

## 何时使用

- 验收已过,改动准备合并、发布或交给别人接手。
- 工作跨会话,中途就要交接,不必等到发布前。
- 同一条经验已经出现过两次,正在考虑写进长期规范。

## 怎么用

1. 先写发布顺序。跨仓、跨端的改动有依赖关系,谁必须先合、谁依赖谁,写成有序清单并注明理由。顺序靠记性,就会在某个仓先上线时暴露。
2. 再写回滚路径。每一步对应的退回动作、触发条件和开关位置,逐条写下来。发布这件事只存在于对话里,等于没有。
3. 写交接文档,对象是一个全新的会话。七件:目标、已完成、关键决策在哪、相关谱与差异的位置、验证状态、剩余风险、下一步。
4. 引用而非复制。已有产物用路径或链接指过去,不重抄内容。复制会造出第二份事实源,而第二份总是先过期。
5. 交接文档落系统的临时目录,不落项目工作区。工作区是共享事实源,把带个人中间态的文档放进去,后来者会把它当成项目材料读走。
6. 交接前脱敏:密钥、口令、个人信息先清掉。交接文档通常比原对话传得更远。
7. 写明建议调用的技能。接手的人不必从零猜流程该从哪里续。
8. 经验回流只收会反复影响判断的内容。一次性的字段、日期、排期不收;规范库什么都收,最后会成为没人读的垃圾场。
9. 把交付范围与未覆盖部分登记到票的 Log,包括明确没做的事。

**判据。** 一个没参与过这次工作的人,只读交接文档,能说出下一步动作是什么,并沿着引用找到依据。

## 边界

- 不改代码。发现问题退回落码,不在收尾时顺手改。
- 不替代验收。验收未过就没有可交付的东西,交接无从写起。
- 不决定合并时机。合并是授权动作,与看守、审查分开;收尾只保证材料齐备。
- 交接不是压缩率越高越好。目标是让下一个人立刻能开工,不是把对话缩到最短。
