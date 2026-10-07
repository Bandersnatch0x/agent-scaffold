---
name: {{workflow-entry-name}}
description: Use the installed workflow pack as this repository's default engineering workflow for investigation, design, implementation, review, and verification.
---
<!-- scaffold-stamp: agent-scaffold/templates/agents/workflow-entry.md@{{template-commit}} -->

# 项目工作流入口

先读取项目根规则和本任务的阶段出口、票据与验收约束，再读 `{{workflow-router}}` 并选择对应任务配方。只加载实际触发的叶技能，不复制原版步骤到本文件。

- 内部技能引用从 `{{workflow-package-dir}}/skills/` 解析，优先本项目的原版来源，避免裸名称同名误路由。
- 派发、问答、任务记录、控制和循环机制映射到宿主实际支持的能力。角色模型默认继承当前模型；只有用户明确指定且宿主可用时才改变。无法映射的能力明确报告，不伪造调用。
- 原版与项目规则冲突时保留项目授权、提交历史、票据权威及验收硬门，记录分歧。安装包不授权合并、强推、部署、删除或发送外部消息。
- 只读调查不修产品或启动服务。代理派发失败不得当作独立复核；后台运行需要已验证的实际执行器。
- 过程记录沿用项目本地面约定。区分来源完整、宿主发现、依赖就绪和真实运行，不能由上一层通过推断下一层通过。
