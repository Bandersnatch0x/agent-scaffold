// 本仓自加(不在装配模板内):密钥模式判定。
//
// 关切:明显形态的密钥写进仓时被门禁拦下,不靠人眼。它是**粗筛**不是保险箱:
// 只认「长得像密钥」的形态,漏报比滥报可接受得多——滥报的判定会被绕过,绕过一次就永远失效。
// 占位符、示例值、模板表达式一律放行,理由同上。

export const config = {
  // [说明, 正则源串, 标志位?]。模式本身不含真值,写在这里不会自曝。
  // 两点纪律:标志位单列(JS 不支持 (?i) 这类内联标志);字面量用普通字符串写,
  // 不要用原始串——原始串里写两个反斜杠会拿到「反斜杠+b」,那不是词边界。
  patterns: [
    ['云厂商访问键 id', '\\bAKIA[0-9A-Z]{16}\\b'],
    ['代码托管平台令牌', '\\bgh[pousr]_[A-Za-z0-9]{36,}\\b'],
    ['服务商密钥前缀', '\\bsk-[A-Za-z0-9]{20,}\\b'],
    ['云控制台密钥', '\\bAIza[0-9A-Za-z_-]{35}\\b'],
    ['协作平台令牌', '\\bxox[baprs]-[A-Za-z0-9-]{10,}\\b'],
    ['私钥文件头', '-----BEGIN [A-Z ]*PRIVATE KEY-----'],
    ['键值形态的长随机串', '\\b(?:api[_-]?key|secret|token|passwd|password)\\b\\s*[:=]\\s*["\x27][A-Za-z0-9_+/=-]{20,}["\x27]', 'i'],
  ],
  // 允许面:值里出现这些记号即视为占位符或模板表达式,放行。
  // 用**字符串包含**判断而不是正则——手工拼正则的转义层级是已踩过的坑。
  allowMarkers: ['${{', '<', '...', 'example', 'placeholder', 'redacted', 'dummy', 'sample', 'changeme', 'your-', 'your_', 'xxx'],
};

/** 占位符判定:大小写不敏感的子串包含。 */
function isAllowed(value) {
  const low = String(value).toLowerCase();
  return config.allowMarkers.some((m) => low.includes(m.toLowerCase()));
}

export const checks = [
  {
    id: 'secrets',
    kind: 'lexical',
    hint: '把真值挪出仓(环境变量或本地面配置);确属示例则在值里写明 example / placeholder',
    floor: 5,
    // 扫描面含 html:ownership 已把 html 当产物面(生成物也是产物),密钥判定不该比它窄
    discover: (ctx) => ctx.files(/\.(md|mjs|json|ya?ml|txt|sh|ts|js|html)$/),
    run(ctx, corpus) {
      const out = [];
      for (const f of corpus) {
        ctx.lines(f).forEach((line, i) => {
          for (const [label, src, flags = ''] of config.patterns) {
            for (const m of line.matchAll(new RegExp(src, `g${flags}`))) {
              if (isAllowed(m[0])) continue; // 占位符/模板表达式放行
              out.push({ file: f, loc: i + 1, msg: `疑似密钥(${label})` });
            }
          }
        });
      }
      return out;
    },
  },
];
