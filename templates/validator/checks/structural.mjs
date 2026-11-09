// scaffold-stamp: agent-scaffold/templates/validator/checks/structural.mjs@{{template-commit}}
// 装配指引:本件是「结构类」判定件,按目标仓实情改 TEXT_EXT / LINK 参数;填毕删本段。

/**
 * 结构类:只判文本形态,不判内容对错。纯机械,无仓别假设。
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const TEXT_EXT = /\.(md|mjs|json|yaml|yml|txt)$/;

export const checks = [
  {
    id: 'tail-newline',
    kind: 'structural',
    hint: '补齐末尾换行:printf "\\n" >> <file>',
    floor: 5,
    discover: (ctx) => ctx.files(TEXT_EXT),
    run(ctx, corpus) {
      const out = [];
      for (const f of corpus) {
        const raw = ctx.text(f);
        if (raw.length === 0) continue; // 空文件不判尾
        // 行尾归一后再判「多换行」:CRLF 检出下 \r\n\r\n 不以 '\n\n' 结尾,旧写法会整类漏报。
        const tail = raw.replace(/\r\n/g, '\n');
        if (!tail.endsWith('\n')) out.push({ file: f, loc: 'EOF', msg: '文件不以换行结尾' });
        else if (tail.endsWith('\n\n')) out.push({ file: f, loc: 'EOF', msg: '文件以多个换行结尾' });
      }
      return out;
    },
  },
  {
    id: 'json-parse',
    kind: 'structural',
    hint: '修掉 JSON 语法后重跑;不要在清单里加注释',
    discover: (ctx) => ctx.files(/\.json$/),
    run(ctx, corpus) {
      const out = [];
      for (const f of corpus) {
        try {
          JSON.parse(ctx.text(f));
        } catch (e) {
          const lm = String(e.message).match(/line (\d+)/);
          out.push({ file: f, loc: lm ? Number(lm[1]) : 1, msg: `JSON 解析失败:${e.message}` });
        }
      }
      return out;
    },
  },
  {
    id: 'dead-link',
    kind: 'structural',
    hint: '改指向真实路径,或删该链接',
    floor: 1,
    discover: (ctx) => ctx.files(/\.md$/),
    run(ctx, corpus) {
      const out = [];
      const linkRe = /\[[^\]]*\]\(([^)\s]+)(?:[ \t]+(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|\((?:\\.|[^)\\])*\)))?[ \t]*\)/g;
      for (const f of corpus) {
        let inFence = false;
        ctx.lines(f).forEach((line, i) => {
          if (/^\s*```/.test(line)) {
            inFence = !inFence;
            return;
          }
          if (inFence) return;
          for (const m of line.matchAll(linkRe)) {
            const target = m[1];
            if (/^(https?:|mailto:|#)/.test(target) || target.includes('{{')) continue;
            const pathOnly = target.split('#')[0];
            if (pathOnly === '') continue;
            if (!existsSync(join(ctx.root, dirname(f), pathOnly))) {
              out.push({ file: f, loc: i + 1, msg: `相对链接目标不存在:${target}` });
            }
          }
        });
      }
      return out;
    },
  },
];
