---
name: acceptance-review
description: "Gate a delivery on independent evidence: a revert test that fails without the change, a standards axis and a spec axis reviewed in separate contexts, and an explicit record of what was not run. Use before calling work done, before handing it to someone else, or when the same agent built and tested it. Not for writing the spec, cutting tickets, or fixing what the review finds."
---
<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/acceptance-review/SKILL.md@{{template-commit}} -->

# 验收

要回答的只有一个问题:有什么证据证明做对了。这一站不产出改动,只产出裁决。

## 何时使用

- 一次交付准备宣布完成。
- 改动要交给别人接手,或要合并。
- 写代码的人和跑测试的人是同一个,而它正准备自己宣布通过。

## 怎么用

1. 先跑全量,不看定向。日志完整落盘后整体读取,管道截断后只看尾部不算数。定向全绿推不出全量全绿,这一步没有捷径。
2. 做回退测试。把改动撤掉、旧代码放回去,新写的测试必须真红,而且红在它声称守住的那个行为上。编译不过、用例被跳过、红了但报的是别的错,三种都不算。
3. 双轴各审一遍,而且不许同一个上下文审两轴。标准轴对照仓库既有规范;规格轴对照谱里的原文。
4. 两份报告分开列出,合并不重排。一合并,「代码写得规范」和「需求做对了」就混成一件事,一个 FAIL 会被一堆 PASS 平均掉。
5. 符合度核查逐条对谱,包括范围外那一节。谱写明不做的事,做了也算不符合。
6. 记录跑在哪。结论必须写明当时的 head。之后有人再 push,原结论不覆盖新增内容,须重评。
7. 证据分三档写清:跑了且通过、跑了不通过、没跑。没跑的逐条列出并说明为什么。空着的「没跑」清单等于宣称一件都没漏,这句话要能被别人核对。
8. 三个通道允许互相矛盾。页面测试通过、标准轴通过、规格轴失败,结论仍是阻塞。裁决依规格,不依多数票。

**判据。** 另一个人只读验收记录,能复现你在哪个提交上跑了什么,以及哪条证据支撑了哪个结论。

## 边界

- 不修发现的问题。修改是落码的事,验收只出裁决;边审边改会让证据与被审对象脱节。
- 不改谱。规格轴发现需求本身有矛盾,退回成谱,不在验收里私自改判据。
- 不决定发布。发布顺序、开关与回滚属于交付沉淀。
- 没有新鲜证据就不声称完成。「应该能过」「刚才跑过」「本地是绿的」都不是证据。
- 定向测试的结果可以作为进度信号,不能作为通过依据。这两个用途混用,是这类验收最常见的失效。
