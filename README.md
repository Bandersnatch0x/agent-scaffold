# agent-scaffold

个人 agent 资产脚手架:承载权威 dev-workflow 模板与流水线各阶段的执行技能,提供 /setup 装配工具,把 agent 资产初始化进目标项目。

## 快速开始

按你要做的事挑一条,三条互不依赖。

- **把资产装进某个项目** — 在该项目的代理会话里跑 `/setup agents`。它写根指令、工作流、票据约定,并复制本仓 native workflow pack。无需外部工作流包。
- **在本机挂上流水线技能** — 跑「阶段技能挂载」里的那段 PowerShell,七份技能随 `git pull` 更新,新会话即可见。
- **改本仓** — 开工前跑 `node scripts/validate.mjs`,提交前再跑一次;它全绿才算交付。想知道它守哪些,加 `--list`。

## 范围

- `/setup agents` — AGENTS.md 正文 + CLAUDE.md 薄引用 + workflow/tracker 文档 + native workflow pack + 七份阶段技能(复制进 `.agents/skills/`)
- `/setup runtime` — 运行辅助资产族:准入评估与平台观察器默认装,条件合并执行器须单独明确开启
- `/setup skill <name>` — skill 骨架
- `/setup plugin <name>` — plugin 骨架

只管 agent 资产;代码级项目模板出界。成品 skill 托管与多 CLI 安装归 agent-skills 仓,本仓管「装配」。

## 仓库导览

| 落点 | 装什么 |
| --- | --- |
| `templates/` | 装配母版:根指令、工作流、票据约定、阶段技能、技能与插件骨架、校验器与运行辅助资产模板 |
| `docs/agents/` | 本仓自身的规则正文:工作流、票据、领域文档、执行配方 |
| `skills/workflow/` | 随项目装配的 native workflow router 与 English leaf skills |
| `scripts/` | 机械门禁与运行辅助实现:调度壳、判定件、观察器、条件执行器、装配链验收和回检入口 |
| `incubator/` | 孵化区残留:只剩 `workflow-view/` 的冻结普查快照;阶段技能已迁出 |
| `.agents/` | 本地面,永不提交:研究、工作票据、错题本、验收记录与过程记录 |

`templates/` 是母版,`docs/agents/` 是本仓自己的实例,两者由门禁的防漂移判定对齐。改母版必须连登记表一起改。

`.agents/lessons.md` 是错题本:同一条教训要在 3 个不同日子的复盘里出现,才从台账升进规则正文。同一日重复多次只记一次。台账是本地面产物,不随仓分发。

## 安装(/setup 技能挂载)

技能与模板同住本仓,junction 挂进双 CLI 技能目录,`git pull` 即完成全量更新。PowerShell 单行(无需管理员;类 Unix 终端的 `ln -s` 在本机退化成复制,勿用):

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\setup" -Target "D:\code_space\agent-scaffold\skills\setup"
New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"
```

- 第三 CLI 目录不默认挂载,需要时补一条:`New-Item -ItemType Junction -Path "$env:USERPROFILE\.codex\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"`
- 证据门(#7 裁决):若某宿主新会话不识别 junction 目录下的技能,降级为实体副本——删 junction 后 `cp -r` 同源目录,更新用同一组命令重拷。
- 卸载:`(Get-Item "$env:USERPROFILE\.agents\skills\setup").Delete()`(junction 删除不动目标)。

## 阶段技能挂载

流水线的阶段技能住 `templates/stage-skills/`,要在新会话里可用,同样用 junction 挂进宿主技能目录:

```powershell
foreach ($n in 'chart','drill','charter','slice','build','gate','ship') {
  $t = "D:\code_space\agent-scaffold\templates\stage-skills\$n"
  New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\$n" -Target $t
  New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\$n" -Target "$env:USERPROFILE\.agents\skills\$n"
}
```

这是本机全局挂载:挂上后所有项目的新会话都能看到,技能正文随 `git pull` 更新。同一台机器上换仓只改上面这一行的目标路径。

旧挂载若仍指 `incubator\<名>`,先按下面的卸载命令删掉再跑这段循环,不要直接重跑——路径已迁,旧 junction 会指向空目录。

按项目分发给别人不必手工挂载:`/setup agents` 会把七份阶段技能整目录复制进该项目的 `.agents/skills/`。

这七份阶段技能和 native workflow pack 都有形态判定:`name` 须为小写 kebab,`description` 须为英文且不超过 1024,正文须含英文的 `When to use`、`How to use`、`Boundaries`,不许残留槽位与装配指引。写歪的技能会在交付前被拦下。

还有一条清单一致性判定:上面这条 `foreach` 里的名字必须与 `templates/stage-skills/` 下实际含 `SKILL.md` 的目录逐一对上,双向报出缺列与多列。增删技能时只改正文里的数目、不改清单,会被拦下。

卸载:`Remove-Item "$env:USERPROFILE\.agents\skills\<名>" -Force`,删 junction 不动目标;另一侧同法。

## 状态

v1 已按 #13 验收收口。自主工作流扩展范围与实现边界已在 #33 收敛;当前 native workflow pack 覆盖核心调查、设计、实现、重构、性能、并行、审查、恢复、复盘、验证配方和验收路由。运行器、连接器、常驻启用和真实自动合并仍标为 host-dependent,不能从技能文件存在推断可用。

流水线七段里,探路、拷问、成谱、成票、落码、验收六段已有阶段技能,交付沉淀由 `ship` 收尾。native workflow pack 补充路由、调查、设计、重构、性能、并行、恢复、复盘和审查逻辑;能力矩阵随 pack 分发,两者在 `/setup agents` 中一起复制到目标项目的 `.agents/skills/`。
运行辅助资产已接入 `templates/runtime/` 与 `/setup runtime`;默认只装只读件,远端写入执行器仍需显式开启和目标仓真实验收。

门禁 `node scripts/validate.mjs`;装配链另跑 `node scripts/dogfood.mjs <模板短SHA>`;已装配项目的回检用 `node scripts/check-assembly.mjs <项目路径>`,默认比章节,加 `--content` 逐行比内容。回检只读:不改目标项目,不自动升级。

门禁守什么不必翻源码:`node scripts/validate.mjs --list` 输出每一条判定的类目、语料下限与所在文件。这份清单由判定件自身导出,加一条判定就多一行,不会与实现走散。`--quick` 是同一个门禁的浅模式,只跑判定不跑判定件自测,给钩子这类秒级场景用。

错题本到期提示 `node scripts/lessons-status.mjs`,只读台账、恒退 0。它列出已达 3 日门槛却还没升级的条目;升级本身仍由人写进规则正文。做成会挂的检查反而会让人习惯性忽略它。

## 思路参考

任务配方、真实验收和自主运行契约参考过外部工作流资料,但本仓以自著英文 native workflow pack 实现逻辑,不复制外部代码或技能正文,也不把外部包作为运行依赖。

## 目标项目自动装配

在目标项目的代理会话中调用 `/setup agents`，默认先复制本仓 native workflow pack 与项目入口，再写规则文档。不需要用户逐个安装技能。缺少 native 入口时生成手工回退并明确报告未装配。

默认本地面为 `.agents/`：native pack 在 `.agents/skills/agent-workflow/`，项目入口为 `.agents/skills/agent-workflow/SKILL.md`。只补这些受管路径的忽略规则，不覆盖目标项目已有 `.agents/` 内容。装配前列出既有文件差异，未批准不修改。

同版本且 native pack 与入口完整时不重复写入；已装配规则文档不绕过入口检查。入口有改动、来源不明或目标冲突时保留现状并报告差异,不静默升级。

装配不启动常驻任务、自动分诊或合并。宿主发现和实际运行分别报告;native pack 存在不等于后台执行器、连接器或自动合并已启用。
