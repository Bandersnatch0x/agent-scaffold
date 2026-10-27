# 槽位表:agents 资产模板集(票 #9 范围)

与 `templates/SLOTS.md`(票 #10,skill / plugin 骨架)**同语法,分票登记**。
本表为登记表而非装配件,不带印章槽;寻址已裁:模板住本仓 `templates/`,装配命令直读固定 clone 路径,装配产物盖印章。

## 槽位语法(钦定,与 #10 一致)

- **`{{kebab-case-slot}}` = 必填槽位**:装配时由 agent 扫描目标仓库或询问用户后整体替换(含双花括号)。
- **装配指引注释 = 现场说明,填毕即删**:正文用 `<!-- 装配指引:… -->`,frontmatter / YAML 用行内 `# …`。
- **印章行永久保留**:`<!-- scaffold-stamp: agent-scaffold/<模板路径>@{{template-commit}} -->` 置于 frontmatter(如有)或文首之后,填 commit 后不删。
- **可选段用成对标记**:`<!-- 可选段:<名> 开 -->` … `<!-- 可选段:<名> 关闭 -->`;启用 = 删除标记保留段内内容,不启用 = 连同标记整段删除。
  **删段后归一文件尾**:被删的可选段前面常留一个空行,删完须把文件尾收成恰好一个换行,否则产物以多个换行结尾(行尾判定会报)。
- **变体用文件,不用条件块**。

## 文件清单与装配落点

| 模板 | 装配落点 |
| --- | --- |
| `templates/agents/AGENTS.md` | 仓根 `AGENTS.md` |
| `templates/agents/CLAUDE.md` | 仓根 `CLAUDE.md`(全文一行 @ 引用;可选 local 对见其装配指引) |
| `templates/agents/dev-workflow.md` | `{{agents-doc-dir}}/dev-workflow.md`(默认 `docs/agents/`) |
| `templates/agents/execution.md` | `{{agents-doc-dir}}/execution.md`(默认 `docs/agents/`;操作配方与运行契约,不安装或启动执行器) |
| `templates/agents/issue-tracker.md` | `{{agents-doc-dir}}/issue-tracker.md`(默认 `docs/agents/`) |
| `templates/agents/domain.md` | `{{agents-doc-dir}}/domain.md`(默认 `docs/agents/`;槽位复用 `{{glossary-landing}}` `{{decision-landing}}` `{{template-commit}}`,不新增) |
| `templates/agents/workflow-entry.md` | `{{workflow-entry}}`；本地面,只在原版执行包启用时装配,不提交 |
| `templates/agents/SLOTS.md` | 不装配(登记表) |

## 装配参数(非槽位,先于填槽问定)

| 参数 | 默认 | 作用 |
| --- | --- | --- |
| 语言 | 中文 | 全套装配件正文语言;机器面(frontmatter、字段名)保持英文;同步 AGENTS.md「工作语言」条 |
| 原版执行包 | 开 | 自动安装固定版本原版及本地项目入口；用户明确不装时跳过,规则文档保留手工回退。安装不等于启动服务 |
| 多代理执行 | 自动判定 | 明确要求优先;否则同时具备宿主委派能力与任务授权才开。开 = 保留 dev-workflow.md 可选段与 issue-tracker.md 指针行;关 = 两处连同标记整段删除。不得为保留段落伪造宿主能力 |

装配收尾另有一项**跨件动作**:确认 `{{local-process-dir}}` 已入目标仓忽略规则,且忽略规则**一次写全**——扫一遍仓里的大目录,把过程产物、构建缓存、外部安装物三类同段一次列全(`{{local-process-dir}}` 必在其列),每类附一句理由;合并式写入不覆写既有内容;三类都已覆盖则零动作。该改动计入逐文件 diff 批准,并在装配报告里单列。

## 装配行为

- agents 装配默认包含原版执行包与本地项目入口,操作细则在装配技能的执行包装配说明。来源、固定版本与入口名从模板源 README 的署名记录读取,不从未提交的本机安装反推默认。
- 包、入口和发现方式均就绪后才完成默认装配；明确不装时只装基础规则。项目面文件须 tracked 且 clean,本地包与入口按回执及内容验证,不要求跟踪。
- 原版留在本地面并保留许可证,不纳入产品模板语料、不重写或填槽；本仓生成的入口仍须清槽与盖章。基础规则首次装配、同版本零动作复跑、存量碰撞与默认结构类校验器由机械模板重放夹具验收；执行包只覆盖无网络、无缓存时的只读核验停点和零写入。真实首次安装、已装执行包复跑、执行包冲突与部分安装恢复仍待验收，机械夹具不代表真实装配会话行为。
- 默认自主规则与存量人工硬门有冲突时,逐文件列出冲突和替换条款；未批准不落盘。批准治理规则不同时授权任意合并、部署或服务启动。
- 新件与工作流入口必须同时装配；操作配方中的临时/本地过程落点复用既有槽。正文只引用机制与字段,真实命令沿用工作流绑定表。
- 印章、槽位清理与文件尾规范同既有件；新件也进入模板/实例节结构检查与装配链验证。

## 槽位登记

| 槽位(条目 / 子槽) | 出现于 | 填法 | 默认值 | 校验 |
| --- | --- | --- | --- | --- |
| 出口判据:`{{exit-routing}}` `{{exit-wayfinding}}` `{{exit-grilling}}` `{{exit-spec}}` `{{exit-tickets}}` `{{exit-implement}}` `{{exit-review}}` | dev-workflow.md 流水线表 | 问答(按模板装配指引中的默认建议逐阶段确认) | 见模板装配指引 | 每槽非空,可判定真假 |
| 门禁命令:`{{gate-commands}}`、`{{regen-commands}}` | AGENTS.md 门禁段、工作规则「生成物勿手改」条 | 扫描仓库脚本与持续集成配置提案,问答确认 | 无(必答);无生成器时 `{{regen-commands}}` 处删除该规则条 | 命令可在仓根执行 |
| tracker 路由:`{{tracker-routing}}` | AGENTS.md 开工前指针、issue-tracker.md 文首 | 问答 | 全部本地票 | 非空;含「本地票」时本地票格式可选段必装 |
| 权威文档指针:`{{authoritative-docs}}` | AGENTS.md 开工前指针 | 扫描现有文档提案,问答确认 | 「本文件即权威」 | 所指文件存在 |
| 决策落点:`{{decision-landing}}`、`{{glossary-landing}}` | AGENTS.md 开工前指针 | 扫描 + 问答 | 持久区下 `decisions/`、`glossary.md` | 路径存在或装配时创建 |
| 票落点:`{{ticket-landing}}` | issue-tracker.md 文首 | 问答 | 持久区下 `tickets/` | 与 tracker 路由一致 |
| 验收登记面:`{{review-registry}}` | dev-workflow.md 进入规则 | 问答 | 票的 Log | 非空 |
| research 落点值:`{{research-landing}}` | dev-workflow.md 通用纪律 | 问答 | `research/<主题>` 分支(不并入 main) | 非空 |
| 装配文档落点:`{{agents-doc-dir}}` | AGENTS.md 开工前指针与验收段、本表文件清单 | 扫描既有布局(如已有约定的代理文档目录)+ 问答 | `docs/agents` | 目录存在或装配时创建 |
| 产物目录名:`{{temp-dir}}`、`{{persist-dir}}` | AGENTS.md 工作规则、dev-workflow.md 全量测试纪律、execution.md 证据落点 | 反向提炼优先:扫描到既有产物目录约定则采既有;无则问答 | `.agent/tmp/`(入 .gitignore)、`.agent/keep/`(仅兜底无约定的新仓) | 两值不同;根级合计不超过既有杂项 + 1 |
| 本地面落点:`{{local-process-dir}}` | AGENTS.md 产物两分第二条、issue-tracker.md「个人面与项目面」、execution.md 运行状态 | 反向提炼优先:扫描既有本地个人面约定(已忽略的个人目录)则采既有;无则问答 | `.agents/` | 非空;装配时同轮确保该目录已入忽略规则(按过程产物 / 构建缓存 / 外部安装物三类一次列全,合并式写入,逐文件批准) |
| 命令绑定表:`{{cmd-routing}}` `{{cmd-wayfinding}}` `{{cmd-grilling}}` `{{cmd-spec}}` `{{cmd-tickets}}` `{{cmd-implement}}` `{{cmd-review}}` `{{cmd-nudge}}` `{{cmd-debate}}` | dev-workflow.md 依赖段 | 问答(列用户环境实际命令;六段阶段行默认取随装配落地的阶段技能名) | 阶段技能名(探路 → `chart`、拷问 → `drill`、成谱 → `charter`、成票 → `slice`、落码 → `build`、验收 → `gate`);路由与两机制为「手动」 | 命令在用户环境存在,或为随装配落地的阶段技能名,或值为「手动」 |
| triage 标签映射列:`{{triage-label-pending}}` `{{triage-label-info}}` `{{triage-label-agent}}` `{{triage-label-human}}` `{{triage-label-skip}}` | issue-tracker.md 分诊表 | 扫描后端现有标签 + 问答 | 角色名直译为后端标签名 | 标签在后端存在或装配时创建 |
| 本地票格式可选段开关 | issue-tracker.md 可选段(段内不留槽) | 由 tracker 路由推导:含本地票 → 装,否则整段删 | 装 | 与 tracker 路由一致 |
| 执行入口:`{{workflow-entry}}` | AGENTS.md、本表落点 | 按来源 entryName 从宿主项目技能目录推导 | `.agents/skills/<entryName>/SKILL.md` | 相对项目路径,保持在宿主扫描目录；关闭时仅作显式回退条件 |
| 入口名:`{{workflow-entry-name}}` | workflow-entry.md frontmatter | 读取来源 entryName | 来源记录值 | 与入口目录名一致 |
| 包落点:`{{workflow-package-dir}}` | workflow-entry.md | 将 `{{local-process-dir}}` 与来源 package 按目录段连接,已装时核验实际位置 | `{{local-process-dir}}/<package>` | 解析后不越出目标项目,不覆盖外来目录 |
| 原版路由:`{{workflow-router}}` | workflow-entry.md | 实际包目录加来源 router | 来源记录值 | 启用时是包内实际存在的文件 |

执行包派生值不增加人工必答项；关闭执行包时仍填写入口路径供回退说明,其余派生值仅用于未装配的本地入口模板。

## 印章槽

| 槽位 | 出现于 | 填法 | 校验 |
| --- | --- | --- | --- |
| `{{template-commit}}` | 文件清单中所有带印章的装配件 | 装配时取模板仓短 SHA;工作区 dirty 时追加 `+dirty` | `^[0-9a-f]{7,40}(\+dirty)?$` |

印章是**来源标注而非完整性证明**:校验只判形状(槽位记号或短 SHA,可带 `+dirty`),不证该装配件确由所声称的修订生成 —— 同一个印章行在模板件里是槽位记号、在实装件里是填好的短 SHA,写死值会把「模板印章被就地填值」这种合法变化误报。内容完整性由回执的受管文件哈希与入口哈希承担,不由印章承担。

## 命令绑定表结构

固定两列(阶段 / 机制 → 绑定命令)、固定九行:七阶段(路由 / 探路 / 拷问 / 成谱 / 成票 / 落码 / 验收)+ 两机制(检验追问 / 决策点辩论)。真实命令名只住该表;全套正文一律用阶段名与机制名。示例与默认值一律用中性占位,不得出现外部产品名。探路至验收六段的默认值取自随装配落地的同名阶段技能(`templates/stage-skills/`),路由与两机制仍默认「手动」。
