# agent-scaffold

个人 agent 资产脚手架的领域语言:dev-workflow 模板与 /setup 装配工具。

## Language

**agent 资产**:
装配进目标项目、供 coding agent 消费的文件统称:AGENTS.md 正文、CLAUDE.md 薄引用、dev-workflow、issue-tracker 约定、skill/plugin 骨架。
_Avoid_: 配置文件、agent 文件

**模板**:
带槽位的资产母版,存于本仓,装配时复制填充。
_Avoid_: 样板、boilerplate

**槽位**:
模板中留给目标仓库实情的空位(如门禁命令、tracker 路由),装配时由 agent 扫描目标仓库填充。
_Avoid_: 占位符、变量

**装配**:
在目标项目内运行 /setup,把 agent 资产实例化进该项目的动作。
_Avoid_: 安装、生成、脚手架化

**骨架**:
skill 或 plugin 的最小可用起始结构,装配后由人或 agent 充实。
_Avoid_: 模板(骨架是产物,模板是母版)

**薄引用**:
指令文件只留一行导入指向正文(CLAUDE.md → @AGENTS.md),避免双文件漂移。
_Avoid_: 软链、副本

**毕业**:
本仓生成的 skill 骨架成熟后迁入成品 skill 仓(agent-skills)的动作。
_Avoid_: 发布、上架
