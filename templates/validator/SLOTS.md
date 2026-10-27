# 槽位表:机械校验器装配资产模板(票 #25 范围)

与 `templates/agents/SLOTS.md`(票 #9)、`templates/SLOTS.md`(票 #10)、`templates/hooks/SLOTS.md`(票 #24)**同语法,分票登记**。
本表为登记表而非装配件,不带印章槽;模板住 `templates/validator/`,装配命令直读固定 clone 路径,装配产物盖印章。

## 槽位语法(在钦定五条之上加一条)

前五条同 #9 / #10:`{{kebab-case-slot}}` 必填、装配指引注释填毕即删、印章行永久保留、可选段用成对标记、变体用文件。

**第六条(本模板集专属):JS 模板件的槽位住行尾注释,该行的有效代码是空值安全的默认值。**
未填的模板必须仍是**合法 JS**——否则门禁读不了它(发现面遍历即语法错),判定件自测也 import 不了它。
装配时整行替换为填入值的等价代码。默认值方向一律取**失败安全**:漏填则门禁转红(或退 2),不转静默放过。

先例对照:JSON 无注释语法故装配指引外置(plugin README / hooks 表);JS 语法完整故槽位可内嵌,但只能以注释形态内嵌。

## 判定类目如何参数化(本票的核心答案)

**两格分离:类目给逻辑形状,参数给仓情。**

- **类目(kind)是闭集五型**,决定「怎么判」——纯机械、与仓别无关:
  | kind | 判什么 | 语料面 |
  | --- | --- | --- |
  | `structural` | 文本形态(尾换行 / JSON 可解析 / 相对链接可达 / 带状态文档的头三行与按态节) | 按扩展名 |
  | `registry` | 登记表 ↔ 使用面**双向**一致(用了未登记 / 登记了未用);范围落空即故障 | 登记表范围 |
  | `lexical` | 禁用词根 + 允许区间 + 豁免面 | 全仓文本 |
  | `budget` | 单文件体积封顶(清单驱动) | 清单所列 |
  | `ownership` | 强制归类:文件必须落在某个已声明集合内 | 按扩展名 |
- `registry` 判的是**声明与使用是否同名**,它的「范围内无归属盲区」不在本件、归 `ownership`(强制归类):本件管「这张表与它的使用面是否自洽」,归属件管「文件是否落进某个集合」。两件合看才覆盖登记表全貌。
- **复用槽用 `reuse` 声明,不重复登记**:已出件模板共用的槽(门禁命令、再生命令等)由拥有它的表登记,其他族只声明来源表。两向都因此可言:没声明 `reuse` 就报「使用了未登记」,声明了就不会;来源表的声明只**放行**,不把「必须用上」压给本表(复用不是全量搬入)。
- **参数是仓情**,每件三格:**发现面**(discover)/ **阈值**(floor、清单上限)/ **豁免面**(exempt)。
  新仓装配只填参数,不写逻辑。
- **类目扩税须给理由**:只有当出现一种**真正新的判定形状**时才加 kind;
  已有 kind 能表达的差异一律落参数。「按文件类型列判定」不是新形状,是参数的重复枚举。
  (同 #24 的两轴闭集纪律:闭集按判据定,作业清单不进闭集。)

## 判定件契约(骨架的接口)

每件 `checks/<名>.mjs` 导出两项:

```js
export const config = { /* 槽位值;未填时为空值安全默认 */ };
export const checks = [{
  id,        // 唯一名,报错行里出现
  kind,      // 闭集五型之一:structural / registry / lexical / budget / ownership
  hint,      // 失败文案的下一步(命令式修复指引 + 归属指路)
  floor,     // 语料下限:发现结果少于它 = 校验器自身故障
  face,      // 发现面断言:这些区域必须出现在发现结果里
  discover(ctx),          // 可选;省略则语料 = 全仓文本
  run(ctx, corpus) -> [{file, loc, msg, hint?}]
}];
```

`kind` 不在闭集五型内的件按**校验器自身故障**报出(退 2):写错的类目说明该判定形状没被承认,不静默降级成通用判定。

`run` 是**纯函数**:不打印、不退出、不读环境;`ctx = {root, all, config, files(re), text(rel), lines(rel)}`,不用 `this`。
退出码与打印由调度壳独占——这是判定件可直测的前提。

**自测由调度壳统一调度**:判定件自测与复现清单写成同目录的 `<名>.test.mjs`,由同一入口
`node scripts/validate.mjs` 一并跑(rung:node 内建 `node:test`,零依赖)。
**逐件对齐**:每个 `checks/<名>.mjs` 必须配同名 `<名>.test.mjs`,缺一件即按校验器自身故障退 2
(只卡「一支都没有」会放过「新增一件却没自测」这种更常见的情形);自测未全过同样退 2。
三条路都堵上:件数棘轮管「件少了」,逐件对齐管「件没自测」,自测退出码管「件坏了」。

词汇判定另支持可选配置 `allowPatternsByFile`，形状为相对文件路径到正则源串数组的映射。它与全局 `allowPatterns` 合并，仅放行所指定文件的匹配区间。默认空映射，不新增必答槽；用于署名来源等局部例外，不能为一行引用豁免整份文档。

## 与门禁命令槽的关系(单源,两个投影)

- 装配产物 `node scripts/validate.mjs` 本身就是 `{{gate-commands}}` 的**一个成员**;装配时若不在则加入。
- **不得静默收窄**的机械手段:调度壳的**件数棘轮**——判定件数低于基线即退 2。
  收窄判定面必须显式改基线数字并在报告里给理由;删件而不改基线,门禁直接红。
- 与 #24 钩子模板的接口:钩子的 `{{quick-checks}}` 取自 `{{gate-commands}}` 的秒级子集。
  **入子集取快检模式**:同一条命令加 `--quick`(只跑判定件、不调度判定件自测)。
  两模式共用同一组判定件与同一套退码语义,只差深度——「本地快检 / 全量归门禁」的分工线。
  **本仓实测**:全量 17.4s / 快检 0.3s——自测调度占几乎全部耗时。目标仓按自己的判定件数重测,不搬数字。

## 零依赖约束

- 仅 node 内建(`node:fs` / `node:path` / `node:url`),无第三方依赖,无构建步骤。
- **须在真 node 下跑**:判定件自测由调度壳按 `process.execPath` 拉起;在别的运行时(如 bun)下跑门禁,自测调度会失败并**按自身故障退 2**——这是刻意的(宁可报故障也不静默少判),诊断行会带出运行时的名字。
- 自测用 node 内置 `node:test`(rung 2:标准库够用即用),跑法 `node --test scripts/checks/*.test.mjs`;
  须给**文件通配**而非目录(`node --test scripts/checks/` 在 Node 24 / Windows 上把目录当模块解析并报 `MODULE_NOT_FOUND`——原型首跑即踩);
  文件名须为 `*.test.mjs`,通配写法在 bash 与 PowerShell 下都成立(bash 交给 shell 展开,PowerShell 原样传给 node 自己展开)。
- 动态 `import()` 目录加载判定件,不引清单生成器、不做代码生成。

## 文件清单与装配落点

| 模板 | 装配落点 |
| --- | --- |
| `templates/validator/validate.mjs` | 目标仓 `scripts/validate.mjs`(调度壳) |
| `templates/validator/checks/<名>.mjs` | 目标仓 `scripts/checks/<名>.mjs`(判定件) |
| `templates/validator/checks/<名>.test.mjs` | 目标仓 `scripts/checks/<名>.test.mjs`(件自测) |
| `templates/validator/FORMAT.md` | 不装配(规格件;目标仓要落地格式纪律时自行裁剪一份) |
| `templates/validator/SLOTS.md` | 不装配(登记表) |

## 装配参数(非槽位,先于填槽问定)

| 参数 | 默认 | 作用 |
| --- | --- | --- |
| 校验器 | 关 | 关 = 不装;开 = 按下方裁剪规则逐件提案 |
| 单位 | `bytes` | 配额类判字节还是词;按仓内既有文档纪律定 |

## 裁剪规则(装配时逐件裁)

**默认只装结构类**——它零配置、纯机械、任何仓都成立。其余四类各需一份仓情配置,缺配置即退 2(失败安全),故不预装。

| 件 | 装的条件 | 扫描依据 |
| --- | --- | --- |
| `structural` | 恒装(含自测) | — |
| `lexical` | 仓内有禁用词纪律或外部名边界纪律 | 既有词根表 / 命名纪律文档 |
| `budget` | 仓内有指令文件或文档的体积纪律 | 既有清单 / AGENTS.md 预算条 |
| `ownership` | 仓内有目录归属约定 | 既有目录纪律 |
| `registry` | 仓内有带槽位的模板或登记表 | 既有登记表 |
| `doc-format` | 仓内有带状态的决策记录或谱(且落成文件) | 既有记录目录 / 格式纪律文档 |

未装件**整件删除**(含自测);装了而未填 config 的件会退 2,不会静默放过——故「漏填」比「漏装」更扎眼,这是刻意的方向。

## 槽位登记

本件只是**链路**上的一个环节:调度壳遍历发现面 → 载入件 → 三自检(件数棘轮 / 语料下限 / 发现面断言) → 调度 → 自测统一调度 → 汇总退码。

| 槽位 | 出现于 | 填法 | 默认值 | 校验 |
| --- | --- | --- | --- | --- |
| `{{check-count-floor}}` | `validate.mjs` | 装配后的判定件数(棘轮基线) | `5` | 正整数;低于实际件数则门禁红(失败安全) |
| `{{skip-dirs}}` | `validate.mjs` | 不扫的目录名数组 | `['.git', '.scratch', '.agents', 'node_modules']` | 合法 JS 数组字面量 |
| `{{lexical-roots-file}}` | `checks/lexical.mjs` | 词根表路径(一行一词根,`#` 起注释) | `scripts/external-names.txt` | 文件存在且非空,否则退 2 |
| `{{lexical-allow-patterns}}` | `checks/lexical.mjs` | RegExp 源串数组,命中区间完全落其内则放行 | `[]` | 可 `new RegExp`;空数组合法 |
| `{{lexical-exempt}}` | `checks/lexical.mjs` | 豁免面路径前缀数组(词根表自身、署名面必须在内) | `[]` | **空数组为漏填信号**:词根表会被自己的词根报出 |
| `{{lexical-scan-prefixes}}` | `checks/lexical.mjs` | 扫描面路径前缀数组;只扫**会随装配分发的面**,仓内内部脚本不适用本规则 | `['templates/']` | 非空且至少命中一个文件,否则语料下限自检报故障 |
| `{{budget-manifest}}` | `checks/budget.mjs` | 预算清单路径,形态 `{"路径":上限,…}` | `scripts/doc-budgets.json` | 文件存在且非空,否则退 2 |
| `{{budget-unit}}` | `checks/budget.mjs` | `'bytes'` 或 `'words'` | `'bytes'` | 二值之一 |
| `{{ownership-sets}}` | `checks/ownership.mjs` | `{'集合名':'前缀/' 或 '精确路径' 或 ['多模式']}` | `{}` | 非空,否则退 2;仓根文件须逐条列出 |
| `{{doc-format-manifest}}` | `checks/doc-format.mjs` | 文档清单路径,形态 `{"文档路径":"态"}`;态必须在 `requiredSections` 里声明 | `docs/notes/manifest.json` | 文件存在且非空、可解析,否则退 2;态未声明也退 2 |
| `{{doc-format-sections}}` | `checks/doc-format.mjs` | 态 → 必需节标题数组(不含首节与跨态强制节) | 提案:方案/验收判据/风险;已实现:决定/后果;否决:空 | 至少声明一个态 |
| `{{doc-format-first-section}}` | `checks/doc-format.mjs` | 首个二级节的固定标题 | `问题` | 非空 |
| `{{doc-format-mandatory-sections}}` | `checks/doc-format.mjs` | 跨态强制节标题数组 | `['被否选项']` | 非空 |
| `{{doc-format-forbidden-sections}}` | `checks/doc-format.mjs` | 态 → 该态禁用节标题数组(态间迁移须改写完成) | 已实现:方案/计划/迁移计划/验收判据 | 可为空对象 |
| `{{doc-format-status-key}}` | `checks/doc-format.mjs` | 状态行的键名 | `Status` | 非空 |
| `{{registries}}` | `checks/registry.mjs` | `[{file, scope:[…], section:'节标题正则源串', exempt:[…], reuse:[{file,section}]]}` | `[]` | 非空且各表范围非空,否则退 2;范围匹配不到任何使用面也退 2;`reuse` 来源表解析为空也退 2 |
| `{{template-commit}}` | 各模板印章行(md 用 `<!-- … -->`,JS 用 `// …`) | 装配时取模板仓短 SHA;dirty 时追加 `+dirty` | — | `^[0-9a-f]{7,40}(\+dirty)?$` |

**复用槽**(不新登记,取值口径见 #9 表):`{{gate-commands}}`。

## 装配行为

- 入口:`/setup validator`(既有子命令族新增一支)。
- **默认关**:校验器会新增脚本并进入交付门禁,须显式开。
- 逐件 diff 批准(装配件全为新增文件,不动既有);`.gitattributes` 无需改动(脚本无扩展名问题、node 读文本不受 CRLF 影响——`lines()` 已按 `\r?\n` 切分)。
- 装配后**两模式各跑一次**:全量(默认)退 0 且自测全过,快检(`--quick`)退 0——后者是钩子要用的形态。
- 装配即冒烟**两条都要过**:`node scripts/validate.mjs`(退出 0)与 `node --test scripts/checks/*.test.mjs`(全通过)。任一不过即装配失败,不留半装状态。
- 报告逐件标注 已装配 / 未装配(及裁剪理由)。

## 门禁联动(装配面外,但必须一并改)

本模板件落盘后须同步 `scripts/validate.mjs` 的面登记(同 #24 该节)。**且本模板集专有一条**:
既有校验器的「登记表归属」是**硬编码前缀表**(`templates/agents/` → 表 A,其余 → 表 B),
第三张登记表(本表)会被默认算进表 B,判定看似正常实则错判。
`registry` 判定件的设计正对此而发:**归属取自登记表自身的范围声明**。
故本模板集的落码前置是:**把既有 `scripts/validate.mjs` 的登记表归属改为范围声明式**,而不是给第三张表再补一个前缀分支。

**「加一行」指的是每格一行,不是整族一行。** 新增一个资产族时,门禁侧要动的格有四处,各一行配置:
登记条目(`registry` 件的 `registries`)、归属集合(`ownership` 件的 `sets`)、印章面(同件或本仓自加的印章判定)、
件数基线(`validate.mjs` 的 `{{check-count-floor}}`)。四处均为声明式,不动判定逻辑。

**无槽位的资产族是例外**:`templates/stage-skills/` 这类不带 `{{…}}` 槽位的族不登记本件——
`registry` 要求每张已登记的表解析出至少一个槽位,登进一张空表只会让本件报自身故障。
这类族只动**归属集合**与**印章面**两处;件数基线数的是判定件,与资产族无关,不动。
