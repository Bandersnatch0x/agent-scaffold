# agent-scaffold

个人 agent 资产脚手架:承载权威 dev-workflow 模板,提供 /setup 装配工具,把 agent 资产初始化进目标项目。

## 范围

- `/setup agents` — AGENTS.md 正文 + CLAUDE.md 薄引用 + dev-workflow(带仓库槽位)+ issue-tracker 约定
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

v1 实现中:设计地图(#1)已达阵,spec 见 #13;门禁 `node scripts/validate.mjs`。
