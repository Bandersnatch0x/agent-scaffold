# 槽位表:阶段技能模板集

<!-- 范围:templates/stage-skills/。本族**无槽位**,只登记装配面与印章面;
     槽位语法与 templates/SLOTS.md、templates/agents/SLOTS.md 同源,不另立一套。 -->

本目录住阶段执行与交付收尾技能。母版一份，由 `node scripts/install-skills.mjs --stages` 安装为全局副本，或由 `/setup agents` 复制到目标项目。安装成功只证明文件就位，宿主发现须在新会话核验。本族由 `incubator/` 整体迁入，此后模板族是唯一源。

## 阶段与技能对照

| 阶段 | 技能名 | 说明 |
| --- | --- | --- |
| 探路 | `chart` | 边界不清或依赖未明时先建图 |
| 拷问 | `drill` | 授权内取舍记理由，人工硬门按项目批次裁决 |
| 成谱 | `charter` | 把已定需求写成可执行的谱 |
| 成票 | `slice` | 切成可独立验收的垂直切片 |
| 落码 | `build` | 先建验证入口,再做最小修改 |
| 验收 | `gate` | 只出裁决，独立要求依固定契约及仓库规则 |
| 交付沉淀 | `ship` | 发布顺序、回滚路径与交接 |

路由一段没有对应技能:它是一张判断表,继续住 `docs/agents/dev-workflow.md` 的进入规则,不做成技能。

`charter` 在实现前固定带来源、版本和要求 ID 的验收契约；`gate` 按同一契约逐项记录结果及证据。契约仍住既有规格，不新增第二份权威；运行时准入协议由运行时模板族登记。更新模板不会自动刷新已安装技能，旧副本需按既有装配流程审阅后更新。

## 槽位语法(本族:无槽位)

- 风险接受记录由拷问定义、成谱引用、验收复核；成谱区分交付前验收与交付后观察，验收按风险检查缺陷敏感性。文件清单与装配方式不变。
- **本族不含 `{{…}}` 槽位**,装配不问仓库、不填槽,因此**不进** `scripts/checks/registry.mjs` 的登记表声明——该件要求每张已登记的表解析出至少一个槽位,本表会给不出。本族的联动只有两处:归属集合与印章面。
- **整目录复制**:装配时把 `templates/stage-skills/<name>/` 整目录复制为 `<项目根>/.agents/skills/<name>/`,目录名即技能名,不合并、不覆盖已存在目录。
- **印章由各自 `SKILL.md` 承载**:`<!-- scaffold-stamp: agent-scaffold/templates/stage-skills/<name>/SKILL.md@{{template-commit}} -->` 紧跟 frontmatter 闭合线,填毕保留;整目录复制时按开场印章值整体替换。
- **无装配指引、无可选段、无变体**:正文即成品,分发后不再裁剪;唯一的装配动作是复制目录并填印章。
- 本表自身**不装配**。
- 全局安装器从本目录发现技能并填来源印章；同内容跳过，已有不同内容、额外文件或技能链接报冲突，不覆盖。全局安装不修改目标项目，也不自动刷新旧副本。

## 文件清单与装配落点

| 模板 | 装配落点 |
| --- | --- |
| `templates/stage-skills/chart/SKILL.md` | `<项目根>/.agents/skills/chart/SKILL.md` |
| `templates/stage-skills/drill/SKILL.md` | `<项目根>/.agents/skills/drill/SKILL.md` |
| `templates/stage-skills/charter/SKILL.md` | `<项目根>/.agents/skills/charter/SKILL.md` |
| `templates/stage-skills/slice/SKILL.md` | `<项目根>/.agents/skills/slice/SKILL.md` |
| `templates/stage-skills/build/SKILL.md` | `<项目根>/.agents/skills/build/SKILL.md` |
| `templates/stage-skills/gate/SKILL.md` | `<项目根>/.agents/skills/gate/SKILL.md` |
| `templates/stage-skills/ship/SKILL.md` | `<项目根>/.agents/skills/ship/SKILL.md` |
| `templates/stage-skills/SLOTS.md` | 不装配(登记表) |

装配落点是目标项目的 `.agents/skills/`，按 `templates/agents/SLOTS.md` 的忽略阶梯保留 `skills/` 子树并随**目标仓**提交；本仓自身的 `.agents/` 是完全本地面，永不提交。

gate 的装配副本沿用该独立验收出口：要求独立但审查缺席不自动通过；固定契约及仓库规则均不要求独立的只读说明不新增必经轮次。

## 印章面

| 模板 | 印章形态 |
| --- | --- |
| 上表各 `SKILL.md` | 各自带与自身路径一致的印章行,占位为 `{{template-commit}}` |
| `templates/stage-skills/SLOTS.md` | 豁免(登记表) |

印章值口径同 `templates/agents/SLOTS.md`「印章槽」:装配时取模板仓短 SHA,工作区 dirty 时追加 `+dirty`;校验只判形状,不证内容完整性。
