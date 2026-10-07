# agent-scaffold

个人 agent 资产脚手架:承载权威 dev-workflow 模板,提供 /setup 装配工具,把 agent 资产初始化进目标项目。

## 范围

- `/setup agents` — AGENTS.md 正文 + CLAUDE.md 薄引用 + dev-workflow(带仓库槽位)+ issue-tracker 约定 + 领域文档与任务操作配方
- `/setup skill <name>` — skill 骨架
- `/setup plugin <name>` — plugin 骨架

只管 agent 资产;代码级项目模板出界。成品 skill 托管与多 CLI 安装归 agent-skills 仓,本仓管「装配」。

## 安装(/setup 技能挂载)

技能与模板同住本仓,junction 挂进双 CLI 技能目录,`git pull` 即完成全量更新。PowerShell 单行(无需管理员;类 Unix 终端的 `ln -s` 在本机退化成复制,勿用):

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\setup" -Target "D:\code_space\agent-scaffold\skills\setup"
New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"
```

- 第三 CLI 目录不默认挂载,需要时补一条:`New-Item -ItemType Junction -Path "$env:USERPROFILE\.codex\skills\setup" -Target "$env:USERPROFILE\.agents\skills\setup"`
- 证据门(#7 裁决):若某宿主新会话不识别 junction 目录下的技能,降级为实体副本——删 junction 后 `cp -r` 同源目录,更新用同一组命令重拷。
- 卸载:`(Get-Item "$env:USERPROFILE\.agents\skills\setup").Delete()`(junction 删除不动目标)。

## 状态

v1 已按 #13 验收收口。自主工作流扩展范围见 #33;当前规则与操作配方覆盖默认自主授权及全部任务分支,运行器、连接器、常驻启用和真实自动合并仍须分别实现与验收,不能从文档存在推断可用。

门禁 `node scripts/validate.mjs`;装配链另跑 `node scripts/dogfood.mjs <模板短SHA>`。

## 思路参考

任务配方、真实验收和自主运行契约参考 pstack（定点提交 `9f451cf875ad1239912762f67741e8e5ba6ac0f1`）,以本仓术语独立编写;本批未复制其代码或技能正文。后续若复用实质代码或文本,须另保留原版权与许可。
