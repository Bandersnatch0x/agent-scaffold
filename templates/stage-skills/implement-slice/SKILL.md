---
name: implement-slice
description: "Implement one approved ticket through a short feedback loop: a verification entry built before the edit, a test that fails first, the smallest change that makes it pass, and a handoff to a review in another context. Use when a ticket is approved and the code change starts, or when a bug needs reproducing before fixing. Not for cutting tickets, and not for reviewing your own work."
---
<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/implement-slice/SKILL.md@{{template-commit}} -->

# 落码

写代码不是这一站的难点。难点是让每次修改都能被立刻证伪,并且在自己看不见的地方留下可查的痕迹。

## 何时使用

- 票已批准,开始动代码。
- 缺陷修复:先复现再改,复现不了就先补证据。
- 一处改动反复修不过,正在考虑再加一层补丁。

## 怎么用

1. 输入是票,不是印象。开工前读这张票的验收行为;读不出「怎样算完成」就先回成票,不要在实现里替它定义完成。
2. 先建验证入口,再做修改。缝在成谱阶段就定过,这一站不临场发明观察点。入口可以是一条单测、一次契约检查、一次编译,或一个可重复的最小场景。
3. 先让它红。看到它因为缺这个行为而失败,再动手。测试后补,等于照着刚写完的代码写断言,验证的是自洽而不是正确。
4. 做最小修改。一次只改能独立解释的一小块;改十几个文件再跑全量,失败后无法归因,只能靠猜。
5. 快检查常跑,全量留到收尾跑一次。定向结果只证明你改的那一处,推不出整体;把它当进度信号,不要当通过依据。
6. 失败先归因再动手。三类分开:负载引起的抖动、自己改坏的、本来就红的。三类处置不同,混在一起处理会掩盖真缺陷。
7. 同一处连续三次修不过,退回去。这是设计问题不是手速问题,退成谱看边界或退成票看切口,不在地面继续补丁。
8. 收尾三件:提交只含本票的改动;写清跑了什么、没跑什么;交给另一个上下文复核。自己写的代码自己宣布完成,验证的是自我说服。

**判据。** 当前切片有一条新鲜、可重复、能贴进记录的验证结果。拿不出来就说明这一片还没完成,不管代码写得多顺。

## 边界

- 不改谱。实现中发现需求本身有问题,退回成谱并记下理由。
- 不切票。发现切口不对,退回成票。
- 不自审。写完就结束,复核交给验收阶段的独立上下文。
- 不做发布。顺序、开关与回滚属于交付沉淀。
- 不顺手扩大范围。路上发现的问题开新票,不塞进当前这一张。
