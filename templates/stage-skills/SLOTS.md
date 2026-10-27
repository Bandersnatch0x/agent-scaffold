# 槽位表:阶段技能模板集

<!-- 范围:templates/stage-skills/。本族**无槽位**,只登记装配面与印章面;
     槽位语法与 templates/SLOTS.md、templates/agents/SLOTS.md 同源,不另立一套。 -->

本目录住流水线七段的执行技能:母版一份,两个消费者——本机 junction 挂载(新会话可见)与 `/setup agents` 的整目录复制。七份由 `incubator/` 整体迁入,此后模板族是唯一住址,不再复制出第二份正文。

## 阶段与技能对照

| 阶段 | 技能名 | 说明 |
| --- | --- | --- |
| 探路 | `wayfinding-map` | 边界不清或依赖未明时先建图 |
| 拷问 | `requirement-interview` | 一次问一个决策,问清再停 |
| 成谱 | `spec-authoring` | 把已定需求写成可执行的谱 |
| 成票 | `ticket-cutting` | 切成可独立验收的垂直切片 |
| 落码 | `implement-slice` | 先建验证入口,再做最小修改 |
| 验收 | `acceptance-review` | 只出裁决,双轴独立 |
| 交付沉淀 | `delivery-closeout` | 发布顺序、回滚路径与交接 |

路由一段没有对应技能:它是一张判断表,继续住 `docs/agents/dev-workflow.md` 的进入规则,不做成技能。

## 槽位语法(本族:无槽位)

- **本族不含 `{{…}}` 槽位**,装配不问仓库、不填槽,因此**不进** `scripts/checks/registry.mjs` 的登记表声明——该件要求每张已登记的表解析出至少一个槽位,本表会给不出。本族的联动只有两处:归属集合与印章面。
- **整目录复制**:装配时把 `templates/stage-skills/<name>/` 整目录复制为 `<项目根>/.agents/skills/<name>/`,目录名即技能名,不合并、不覆盖已存在目录。
- **印章由各自 `SKILL.md` 承载**:`<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/<name>/SKILL.md@{{template-commit}} -->` 紧跟 frontmatter 闭合线,填毕保留;整目录复制时按开场印章值整体替换。
- **无装配指引、无可选段、无变体**:正文即成品,分发后不再裁剪;唯一的装配动作是复制目录并填印章。
- 本表自身**不装配**。

## 文件清单与装配落点

| 模板 | 装配落点 |
| --- | --- |
| `templates/stage-skills/wayfinding-map/SKILL.md` | `<项目根>/.agents/skills/wayfinding-map/SKILL.md` |
| `templates/stage-skills/requirement-interview/SKILL.md` | `<项目根>/.agents/skills/requirement-interview/SKILL.md` |
| `templates/stage-skills/spec-authoring/SKILL.md` | `<项目根>/.agents/skills/spec-authoring/SKILL.md` |
| `templates/stage-skills/ticket-cutting/SKILL.md` | `<项目根>/.agents/skills/ticket-cutting/SKILL.md` |
| `templates/stage-skills/implement-slice/SKILL.md` | `<项目根>/.agents/skills/implement-slice/SKILL.md` |
| `templates/stage-skills/acceptance-review/SKILL.md` | `<项目根>/.agents/skills/acceptance-review/SKILL.md` |
| `templates/stage-skills/delivery-closeout/SKILL.md` | `<项目根>/.agents/skills/delivery-closeout/SKILL.md` |
| `templates/stage-skills/SLOTS.md` | 不装配(登记表) |

落点是**本地面**:与 `{{local-process-dir}}` 同一处理,受同一条忽略规则覆盖,不进提交建议。

## 印章面

| 模板 | 印章形态 |
| --- | --- |
| 上表七份 `SKILL.md` | 各自带与自身路径一致的印章行,占位为 `{{template-commit}}` |
| `templates/stage-skills/SLOTS.md` | 豁免(登记表) |

印章值口径同 `templates/agents/SLOTS.md`「印章槽」:装配时取模板仓短 SHA,工作区 dirty 时追加 `+dirty`;校验只判形状,不证内容完整性。
