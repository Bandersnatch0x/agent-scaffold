---
name: {{skill-name}} # 1-64 字符;校验正则 ^[a-z0-9]+(-[a-z0-9]+)*$(小写字母数字+单连字符,不以连字符开头/结尾,不得连续)
description: {{skill-description}} # 英文,1-1024 字符;句式「做什么 + 何时用」,模型据此决定是否自动选用本技能
---
<!-- scaffold-stamp: agent-scaffold/templates/skill/SKILL.md@{{template-commit}} -->
<!-- 装配指引:本文件是「模型自动调用型」技能骨架(默认变体)。填毕全部 {{槽位}} 后,删除 frontmatter 内 # 注释与所有「装配指引」注释;印章行保留。技能目录名与 name 保持一致。scripts/ references/ assets/ 按需创建,不预建空目录。 -->

## 何时使用

<!-- 装配指引:1-3 条具体触发场景,与 description 呼应但更具体;近邻不适用的场景移交「边界」段承接。 -->

{{when-to-use}}

## 怎么用

<!-- 装配指引:可执行的主流程步骤;引用资源文件用相对路径(如 scripts/run.sh、references/spec.md),供按需加载。 -->

{{how-to-use}}

## 边界

<!-- 装配指引:明确不做什么、何时停下来问用户、与相邻技能或流程的分工。 -->

{{boundaries}}
