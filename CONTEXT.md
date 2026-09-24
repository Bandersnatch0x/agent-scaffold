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

**项目面**:
随仓提交、约束全体项目维护者的资产面:项目文档、随仓提交的钩子与校验器产物。
_Avoid_: 公共面、共享面

**本地面**:
个人归属、永不提交远端、只约束本机用户的资产面:宿主固定目录下的个人设置与个人钩子。
_Avoid_: 私有面、本地配置(本地面是**约束归属**,不是文件位置)

**钩子四型**:
钩子按「平面 × 失败动作」的闭集四型——注入(会话起始投喂上下文)、快修(自行修复后放行)、拦截(阻断并报错退出)、守卫(不阻断但留证)。作业清单不进闭集。
_Avoid_: 钩子类型、hook 种类

**判定类目**:
机械判据的闭集五型(structural / registry / lexical / budget / ownership)。类目给逻辑形状,参数给仓情;类目扩税须给理由。
_Avoid_: 判定类型、校验种类

**谱**:
成谱阶段的产物:规格文档。落议题票,是落码与验收的权威。
_Avoid_: 规格书、PRD

**缝**:
测试住的公共边界。写测试前须先与用户确认缝;未确认的缝不写测试。
_Avoid_: 接口、边界

**垂直切片**:
窄而完整、穿过每一层、可独立演示验证的票切法;宽带机械改动是它的例外(expand–migrate–contract 三段)。
_Avoid_: 任务拆分、水平切片
