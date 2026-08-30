# plugin 骨架模板

<!-- 本文件是模板使用说明,不随装配复制到目标仓库。 -->

装配后的目标形态(目标仓根):

```
<plugin-repo>/
├── .claude-plugin/
│   ├── plugin.json        # 插件本体清单:必填 name;建议 description、version;skills 用显式路径数组
│   └── marketplace.json   # 市场清单:令本仓可被插件市场命令直接添加;必填 name、owner、plugins
├── .qoder-plugin/
│   └── plugin.json        # 兼容镜像:供读 .qoder-plugin/ 清单目录的宿主消费
└── skills/
    └── <skill-name>/
        └── SKILL.md       # 复用 templates/skill/ 骨架装配,印章随之落位
```

## 三份清单的关系

- **`.claude-plugin/plugin.json` 是唯一本体**:插件叫什么、含哪些技能。`skills` 用显式路径数组而非依赖默认目录扫描——便于同仓切分多集合,也让毕业登记成为「逐条追加一行」的机械动作。
- **`.claude-plugin/marketplace.json` 是分发入口**:`plugins[].source: "./"` 指回本仓,使单仓即市场、可被市场命令直接消费;技能集合仍由 plugin.json 承载,市场条目不重复列举。条目可选字段(description、version、category 等)按需补,骨架保持最小。
- **`.qoder-plugin/plugin.json` 是兼容镜像**:核心字段(name / description / version / skills)与本体同名同义,可加超集扩展字段(如 `descriptionZh` 中文描述、`logo`、`category`);两份手工保持同步,以本体为准。

## 装配要点

- 三份清单装配时同时落地(装配即齐,毕业/分发时不再补件;已裁定)——改动本体时同步改镜像,毕业清单含同义校验步
- JSON 无注释语法:装配指引集中写在本说明,印章不入清单文件,整套 plugin 骨架的印章由 `skills/` 内 SKILL.md 承载
- `skills/<skill-name>/` 用 `templates/skill/` 的对应变体装配;槽位与校验规则见 `templates/SLOTS.md`
- 不需要的建议字段(如 version)整行删除,保持清单可解析
