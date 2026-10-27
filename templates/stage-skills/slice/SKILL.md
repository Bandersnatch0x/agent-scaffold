---
name: slice
description: "Cut a spec into vertical slices so each one is narrow yet crosses every layer, can be demoed or verified on its own, and fits one fresh context. Use after a spec exists and before implementation starts, when the work arrives as one indivisible block or was already split by technical layer. Not for writing the spec, not for implementing it, and not for ticket fields: blocking edges and acceptance criteria are owned by the ticket format, so this skill does not restate them."
---
<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/slice/SKILL.md@{{template-commit}} -->

# 成票

谱有了,不等于能执行。这一站只把方案切成一块块能独立演示的工作。票的字段由票格式定,这一站不重复。

## 何时使用

- 谱已定,要开工,但任务是「实现某某功能」这种一整块。
- 已经按技术层拆过一轮,每个任务都「完成」了却拼不起来。
- 多张票要并行,却没人能说清哪张能先做。

## 怎么用

1. 每条票是一个垂直切片:窄,但完整穿过每一层,不是某一层的横切。协议、后端、前端各自完成却联调不一致,就是横切拆法的产物。
2. 每条票要能独立演示或验证。写不出「做完能演示什么」的票,说明还没切到位,不是粒度问题而是切法问题。这一问是本技能最有分量的判据,别拿它去换字段完备。
3. 大小以装得进一个全新上下文为准。上限不是模型读不读得下,而是一个干净会话能不能稳定做完。
4. 预重构先做,单独成票,排在前面。不先做它,后面每张票都得绕着旧结构走。
5. 阻塞边与验收行为由票格式承载,本技能不重复。切的时候只确认票格式里有地方写这两项,值不在这里定。
6. 收口自查三问:粒度是否合适、阻塞边是否真实、有没有该合并或继续拆的。答不了的记成未决项带回上游,不靠猜补全。
7. 有人在场时,把三问连同自己的答案交人拷问,人只需否决或确认,批准后才开工。没人在场时自己答完,产物标「未与人对齐」,让下游知道这一步只过了自查。

**判据。** 任意一条票拿出来,都能说清「做完演示什么」,且不依赖读别的票。

## 边界

- 不改谱。发现谱有问题,退回成谱,不在拆票时私自改需求。
- 不定票字段。阻塞边、验收行为、状态与依赖由票格式与票工具承载,本技能只保证切法成立。
- 不实现。落码是下一站。
- 不估工时。票的粒度由「能否独立验收」决定,不由人天决定。
- 一张票只解一件事。顺路发现的问题开新票,不塞进当前票。
