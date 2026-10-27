---
name: wayfinding-map
description: "Turn work too large for one session into a reviewable map: an overview ticket holding decisions, fog and notes, sub-tickets attached by ownership edges, and blocking edges that declare order. Use when the boundary of a delivery is unclear or dependencies decide the sequence. Not for cutting an already-specified plan into slices, and not for implementing anything."
---
<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/wayfinding-map/SKILL.md@{{template-commit}} -->

# 探路

能在一个会话里稳定做完的事不要建图。建图有成本,它换的是「下一步做什么」这件事不再靠记忆和猜测。

## 何时使用

- 说不出一次交付的边界在哪,或者要动的地方本身还没摸清。
- 任务之间的先后由依赖决定,而依赖还没查明。
- 已知要做什么,但切口与顺序都不清楚,谁都可能先开工,然后撞在一起。

## 怎么用

1. 先判够不够大。判据是两条:一个会话装不下,或者顺序取决于尚未查明的东西。都不成立就直接做,不要为了整齐而建图。
2. 建总览票,也就是地图。里面三块:已决、迷雾、笔记。已决只追加不覆盖,每次追加带要旨,不只放链接。
3. 切子票。每张子票是一次可独立交付的推进,不是文档的一章。切不出交付行为的,先放进迷雾,不要硬切成票。
4. 挂归属边,把子票挂到地图下;挂阻塞边,声明谁必须先完成。没有阻塞边的并行是赌博,发布顺序会变成记性。
5. 把还不知道的事写成问题放进迷雾。迷雾是下一轮探路的输入,不是失败的证据。把未知伪装成已拆好的票,是这一站最常见的自欺。
6. 认领靠第一次写入。派发前先看认领状态,已认领的不重复派发;并发发生在票之间,同一张票仍只由一个执行者推进。
7. 推前沿。前沿 = 开放、无未闭阻塞、无认领,按图序取首,一次解一张。取首而不是取最想做的,是为了让图的顺序有意义。
8. 回写。解决一张票 = 答案进票的 Log,关票,然后在地图已决里追加一条。地图不更新,下一个人就得把全部票重读一遍。

**判据。** 一个没参与讨论的人只看地图,能说出现在该做哪一张、以及为什么是它。

## 边界

- 不写规格。需求与边界怎么定,属于成谱。
- 不切执行票。谱已定之后怎么切成可独立验收的一片片,属于成票;这一站切的是「往哪里走」,不是「这一刀切多细」。
- 不实现,不评审,不发布。
- 地图不是文档树。子票数量不追求多,追求每张都能单独交付;地图膨胀通常说明该先回拷问把目标收窄。
