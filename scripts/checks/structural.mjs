// scaffold-stamp: agent-scaffold/templates/validator/checks/structural.mjs@9081221

/**
 * 结构类:只判文本形态,不判内容对错。纯机械,无仓别假设。
 */
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';

const TEXT_EXT = /\.(md|mjs|json|yaml|yml|txt)$/;
const MARKER_RE = /<!--\s*可选段\s*[::]\s*(\S+)\s*(开|关闭)\s*-->/g;

export const config = {
  // 本仓自加:登记表与说明件里的可选段标记是语法示例,配对判定不适用于它们
  optionalSectionExempt: [
    'templates/SLOTS.md',
    'templates/agents/SLOTS.md',
    'templates/plugin/README.md',
    'templates/validator/SLOTS.md',
  ],
};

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

  // ---------- 本仓自加(不在装配模板内):可选段配对 ----------
  // 模板的 structural 只判普适文本形态;可选段配对是本仓模板集专有的形态纪律,故在此追加。
  {
    id: 'optional-sections',
    kind: 'structural',
    hint: '启用可选段 = 删成对标记、留段内内容;不启用 = 连标记整段删',
    floor: 2,
    face: ['templates/'],
    discover: (ctx) =>
      ctx.files(/^templates\//).filter((f) => !(ctx.config.optionalSectionExempt ?? []).includes(f)),
    run(ctx, corpus) {
      const out = [];
      for (const f of corpus) {
        const stack = [];
        ctx.lines(f).forEach((line, i) => {
          for (const m of line.matchAll(MARKER_RE)) {
            const [, name, kind] = m;
            if (kind === '开') {
              const dup = stack.find((s) => s.name === name);
              if (dup) out.push({ file: f, loc: i + 1, msg: `可选段「${name}」重复开启(前次在第 ${dup.line} 行)` });
              stack.push({ name, line: i + 1 });
            } else if (stack.length === 0) {
              out.push({ file: f, loc: i + 1, msg: `可选段「${name}」关闭无对应开启` });
            } else {
              const top = stack[stack.length - 1];
              if (top.name === name) {
                stack.pop();
              } else {
                const idx = stack.findIndex((s) => s.name === name);
                if (idx === -1) {
                  out.push({ file: f, loc: i + 1, msg: `可选段「${name}」关闭无对应开启(当前未闭合:「${top.name}」第 ${top.line} 行)` });
                } else {
                  out.push({ file: f, loc: i + 1, msg: `可选段「${name}」与「${top.name}」(第 ${top.line} 行)交叉嵌套` });
                  stack.splice(idx, 1);
                }
              }
            }
          }
        });
        for (const s of stack) out.push({ file: f, loc: s.line, msg: `可选段「${s.name}」开启后未关闭` });
      }
      return out;
    },
  },
];
