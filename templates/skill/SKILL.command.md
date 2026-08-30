---
name: {{skill-name}} # 1-64 字符;校验正则 ^[a-z0-9]+(-[a-z0-9]+)*$(小写字母数字+单连字符,不以连字符开头/结尾,不得连续)
description: {{skill-description}} # 英文,1-1024 字符;命令型仍写「做什么 + 何时用」,供人在技能列表辨认
disable-model-invocation: true # 命令型开关:模型不自动触发,仅由斜杠命令显式调用;产品扩展字段,开放规范无此字段,有的宿主生态用旁挂配置表达同义开关(见格式研究稿)
argument-hint: "{{argument-hint}}" # 英文短提示,说明命令期望的参数;命令不带参数时删除整行;产品扩展字段
---
<!-- scaffold-stamp: agent-scaffold/templates/skill/SKILL.command.md@{{template-commit}} -->
<!-- 装配指引:本文件是「命令型」技能骨架变体,装配时改名为 SKILL.md。填毕全部 {{槽位}} 后,删除 frontmatter 内 # 注释与所有「装配指引」注释;印章行保留。技能目录名与 name 保持一致。scripts/ references/ assets/ 按需创建,不预建空目录。 -->

## 何时使用

<!-- 装配指引:写人工触发场景——用户在什么情况下会敲这条命令;模型不会自动触发本技能。 -->

{{when-to-use}}

## 怎么用

<!-- 装配指引:命令被调用后的执行流程;若吃 argument-hint 声明的参数,写明参数如何进入流程、缺参时如何追问。 -->

{{how-to-use}}

## 边界

<!-- 装配指引:明确不做什么、何时停下来问用户、与相邻技能或命令的分工。 -->

{{boundaries}}
