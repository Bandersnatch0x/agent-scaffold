# 毕业衔接清单:骨架 → 成品技能仓

本文档是操作手册,不是装配模板。**三个参数及其当前取值**:`{{skills-repo-local}}` = `D:\code_space\.orca-workspaces\agent-skills`、`{{skills-repo-remote}}` = 远端 `Bandersnatch0x/agent-skills`、`{{bucket}}` = 目标桶(现有 `engineering/` `product/` `productivity/`)。`{{skill-name}}` 等记号代指被毕业技能的实际值,执行时通替;本文件只存于脚手架仓,不随骨架装配,也不带印章槽。

适用对象:由本仓 skill 骨架装配、已在出生地打磨成熟的技能。
落点规则(已裁):骨架落点跟随装配运行目录——在目标项目运行 = `<项目根>/.agents/skills/{{skill-name}}`(项目技能,宿主原生读取);在脚手架仓运行 = `incubator/{{skill-name}}`(孵化技能,本清单的主路径)。
毕业动作:把技能从出生地迁入成品技能仓(本地 `{{skills-repo-local}}`、远端 `{{skills-repo-remote}}`——**两个路径是参数,不写死**:仓库挪窝只改此处,不改手册其余各行),完成清单登记与双目录链接,并在出生地留痕。

## 0. 毕业判据(全部满足才动手)

- [ ] frontmatter 通过校验:`name` 匹配 `^[a-z0-9]+(-[a-z0-9]+)*$` 且 ≤64 字符;`description` 为英文且 ≤1024 字符
- [ ] 正文「何时使用 / 怎么用 / 边界」三段有实内容;无残留 `{{槽位}}`,无残留「装配指引」注释
- [ ] 至少一次真实会话验证:自动调用型被正确选用,或命令型斜杠命令跑通(命令型另有非交互跑法,见 §6 末)
- [ ] 资源文件(scripts/ references/ assets/,如有)内的相对路径引用全部有效

## 1. 定桶

成品仓技能按域分桶存放:`skills/<bucket>/<skill-name>/`,现有桶:`engineering/`。
归入现有桶或新建桶目录;`{{bucket}}` 命名遵守与技能名相同的正则。

## 2. 迁移文件

```bash
SRC=<出生地技能目录>    # 孵化技能:<脚手架仓>/incubator/{{skill-name}};项目技能:<项目根>/.agents/skills/{{skill-name}}
DST="{{skills-repo-local}}/skills/{{bucket}}/{{skill-name}}"
mkdir -p "$DST" && cp -r "$SRC"/. "$DST"/
```

- 迁移范围:`SKILL.md` + 实际存在的 `scripts/` `references/` `assets/`(骨架不预建空目录,没有就不迁)
- 删除迁入后 `SKILL.md` 中的 `scaffold-stamp` 印章行:印章是装配出处注记,不是成品内容

## 3. 清单登记

编辑 `{{skills-repo-local}}/.claude-plugin/plugin.json`,在 `skills` 数组追加显式路径:

```json
"./skills/{{bucket}}/{{skill-name}}"
```

- `marketplace.json` 无需改动:其插件条目 `source: "./"` 指回本仓,技能集合由 plugin.json 承载
- 成品仓当前无 `.qoder-plugin/` 镜像;若日后补齐,须同步在镜像清单的 `skills` 数组登记同一路径
- 校验清单语法:`python -m json.tool .claude-plugin/plugin.json`
- 镜像同义校验(已裁,防漂移):凡存在 `.qoder-plugin/plugin.json` 的仓,核对 name / description / version / skills 与本体逐字段同义,两份各自过 json.tool

## 4. 双目录链接更新

链式约定:成品仓目录是真源 → `~/.agents/skills/` 挂 junction 指向仓内目录 → `~/.claude/skills/` 再挂向前者(与现存链接方向一致)。

```powershell
New-Item -ItemType Junction -Path "$env:USERPROFILE\.agents\skills\{{skill-name}}" -Target "{{skills-repo-local}}\skills\{{bucket}}\{{skill-name}}"
New-Item -ItemType Junction -Path "$env:USERPROFILE\.claude\skills\{{skill-name}}" -Target "$env:USERPROFILE\.agents\skills\{{skill-name}}"
```

- 无需管理员;类 Unix 终端的 `ln -s` 在本机会退化成复制,勿用
- 验证:`ls ~/.agents/skills/{{skill-name}}/SKILL.md` 与 `ls ~/.claude/skills/{{skill-name}}/SKILL.md` 均可读
- 证据门(继承寻址裁决):若某宿主新会话不识别链接目录下的技能,降级为实体副本 + 用同一组命令刷新

## 5. 出生地留痕(防双载漂移)

- 删除出生地技能目录:链接已指向成品仓,双份并存必漂移、还可能被宿主双载
- 在出生地项目的 agent 文档或 commit message 留一行去向:`{{skill-name}} 已毕业 → agent-skills:skills/{{bucket}}/{{skill-name}}`
- 若骨架孵化于脚手架仓孵化区,同样删除并在 commit 注明毕业去向

## 6. 提交与验收

```bash
cd "{{skills-repo-local}}"
git add "skills/{{bucket}}/{{skill-name}}" .claude-plugin/plugin.json
git commit -m "feat: graduate {{skill-name}} from agent-scaffold skeleton"
git push
```

- [ ] 开新会话:技能出现在技能列表,`description` 显示正确
- [ ] 自动调用型:用「何时使用」段的场景话术试触发;命令型:斜杠命令实跑一次
- [ ] 两处清单(`plugin.json` 与镜像,如有)登记一致

**命令型的非交互跑法(首选,无需人在场)**:把技能放进一个一次性目录的发现路径(如 `<一次性目录>/.agents/skills/{{skill-name}}/`,内容照抄不改),再从该目录用宿主的**非交互/打印模式**把命令连参数一次喂进去,退出码与原始输出即证据。

- 这样证的是「命令展开并按其指令动作」,不是「模型自由发挥」:判据看输出有没有复现 §0 已核过的骨架内部结构(段落名、边界条款、拒绝动作、参数位)。
- 好处是**不必为验证改动产品形态**(把命令型改成自动调用型去自证,是拿产品迁就验证)。
- 宿主确无非交互入口时,才回落到请人在真会话里敲一次;此时把「只能人敲」写进日志,别默认它。
