# 槽位表:skill / plugin 骨架模板(票 #10 范围)

<!-- 范围:templates/skill/ 与 templates/plugin/。槽位语法已与 #9(templates/agents/SLOTS.md)拉齐:同语法,分票登记。 -->

## 槽位语法(本票原型立场)

- **`{{kebab-case-slot}}` = 必填槽位**:装配时由 agent 扫描目标仓库或询问用户后整体替换(含双花括号)。
- **装配指引注释 = 现场说明,填毕即删**:Markdown 正文用 `<!-- 装配指引:… -->`,frontmatter/YAML 用行内 `# …`。
- **变体选择用文件,不用条件块**:模型自动调用型 = `SKILL.md`(默认,占官名);命令型 = `SKILL.command.md`;验证型 = `SKILL.verification.md`;审查型 = `SKILL.review.md`。四种变体均在装配时改名为 `SKILL.md`,同一技能只选一种。变体开关(已裁):装配调用词已指明类型则免问;未指明则问答一问,默认自动调用型。
- **骨架落点跟随运行目录(已裁)**:在目标项目运行 = `<项目根>/.agents/skills/<name>`(项目技能,宿主原生读取);在脚手架仓运行 = `incubator/<name>`(孵化技能,毕业主路径见 `templates/skill/GRADUATION.md`)。**阶段技能不走毕业路**:七份已成文并住 `templates/stage-skills/`,由 `/setup agents` 整目录复制,登记见其 `SLOTS.md`。浏览器验证技能是已成文的 `templates/skill/verify/`,由 `/setup verify` 复制且不走毕业路。
- **印章行保留**:`<!-- scaffold-stamp: agent-scaffold/<模板路径>@{{template-commit}} -->` 是装配产物的出处注记,填 commit 后不删。印章紧跟 frontmatter 闭合线之后——frontmatter 必须居文件首行,注释置前会破坏解析。
- **JSON 清单无注释语法**:装配指引写在 `templates/plugin/README.md`;印章不入 JSON,整套 plugin 骨架的印章由其内 SKILL.md 承载;不需要的建议字段整行删除。
- `templates/skill/GRADUATION.md` 是操作手册而非装配模板:其中 `{{skill-name}}` 等记号执行时通替,不走装配流程,不带印章槽。

## 槽位登记

| 槽位 | 出现于 | 填法 | 校验 |
|---|---|---|---|
| `{{skill-name}}` | SKILL.md frontmatter、技能目录名、plugin 清单 skills 路径 | 小写连字符技能名,目录名与之一致 | `^[a-z0-9]+(-[a-z0-9]+)*$` 且 1-64 字符 |
| `{{skill-description}}` | 四种变体 frontmatter(SKILL.md / SKILL.command.md / SKILL.verification.md / SKILL.review.md) | 英文,句式「做什么 + 何时用 + 必要时的排除条件」;命令型另加一句与相邻命令的分工 | 1-1024 字符 |
| `{{argument-hint}}` | SKILL.command.md frontmatter | 英文短提示,描述命令参数;无参数删整行 | 无硬约束,建议 ≤80 字符 |
| `{{when-to-use}}` | SKILL 正文「何时使用」 | 中文,1-3 条具体触发场景 | — |
| `{{how-to-use}}` | SKILL 正文「怎么用」 | 中文,可执行的主流程 | — |
| `{{boundaries}}` | SKILL 正文「边界」 | 中文,不做什么 / 何时问人 / 与相邻技能分工 | — |
| `{{verify-launch}}` | SKILL.verification.md 正文「启动」 | 中文,把被测系统带起来的主流程与就绪判据 | — |
| `{{verify-doctor}}` | SKILL.verification.md 正文「体检」 | 中文,环境齐备清单与缺项处置 | — |
| `{{verify-drive}}` | SKILL.verification.md 正文「驱动」 | 中文,按特性图逐条走真实用户路径与观测判据 | — |
| `{{verify-evidence}}` | SKILL.verification.md 正文「取证」 | 中文,证据留存方式与可独立复核的判据 | — |
| `{{verify-cleanup}}` | SKILL.verification.md 正文「收尾」 | 中文,清理动作与三态回报 | — |
| `{{feature-map}}` | SKILL.verification.md 正文「特性图」 | 中文,一特性一文件落 references/ 的索引与四个固定小节说明 | — |
| `{{review-basis}}` | SKILL.review.md 正文「定基准」 | 中文,所比之基准(规格 / 标准表 / 基线)与可引用判据 | — |
| `{{review-check}}` | SKILL.review.md 正文「逐条判定」 | 中文,逐条给符合 / 不符合 / 不适用的流程 | — |
| `{{review-buckets}}` | SKILL.review.md 正文「分桶」 | 中文,按目标标准规定的处置桶分类与无遗漏判据 | — |
| `{{review-handoff}}` | SKILL.review.md 正文「递交」 | 中文,只交付发现的产出方式 | — |
| `{{review-standards}}` | SKILL.review.md 正文「判定标准」 | 中文,可内嵌短标准或引用 references/ 长标准;发现须引其数值 | — |
| `{{plugin-name}}` | plugin.json、marketplace.json plugins[].name、镜像 | 小写连字符插件名 | 同技能名正则(本仓约定,规范未限定) |
| `{{plugin-description}}` | plugin.json、镜像 | 英文一句 | 建议 ≤200 字符 |
| `{{plugin-description-zh}}` | .qoder-plugin/plugin.json 的 `descriptionZh` | 中文一句,与英文描述同义 | 建议 ≤200 字符 |
| `{{plugin-version}}` | plugin.json、镜像 | 语义化版本,初始 `0.1.0`;不需要则整行删除 | `^\d+\.\d+\.\d+$` |
| `{{marketplace-name}}` | marketplace.json | 市场名,常用 `<owner>-skills` 形 | 同技能名正则(本仓约定) |
| `{{owner-name}}` | marketplace.json owner.name | 维护者署名或账号名 | 非空字符串 |
| `{{bucket}}` | 毕业清单、可选的分桶式 skills 路径段 | 域桶名(如 engineering);不分桶则省略该路径段 | 同技能名正则 |
| `{{skills-repo-local}}` | 毕业清单:迁移落点、清单登记、链接目标、提交目录 | 成品技能仓的**本地**工作副本路径 | 无(必答;现状见清单首段) | 目录存在且是 git 工作树 |
| `{{skills-repo-remote}}` | 毕业清单首段的去向说明 | 成品技能仓的**远端**仓库标识 | 无(必答;现状见清单首段) | 与远端可对上的 `owner/name` |
| `{{template-commit}}` | 各模板印章行 | 装配时取模板仓 `git rev-parse --short HEAD`;工作区 dirty 时追加 `+dirty`(与开场自报护栏呼应) | `^[0-9a-f]{7,40}(\+dirty)?$` |

## 命名校验规则(规范原文约束)

技能 `name`(开放规范必填):

- 1-64 字符;仅小写字母、数字、连字符
- 不得以连字符开头或结尾;不得出现连续连字符
- 正则:`^[a-z0-9]+(-[a-z0-9]+)*$`(长度另验)
- 技能目录名与 `name` 保持一致

技能 `description`(开放规范必填):1-1024 字符。本仓约定用英文并写「做什么 + 何时用」——模型只凭这一句决定是否选用技能,槽位填得含糊等于技能失联。

示例值一律用中性占位(如 `my-skill`),不得出现外部产品名。
