// 本仓自加(不在装配模板内):项目面壳脚本锁定 LF。
//
// 为什么要有这一支:壳脚本含 CR 时,`#!/bin/sh` 与 `exit 2` 都会被行尾的 \r 打坏
// (票 #24 裁决 A6;实测本仓检出的 pre-commit 曾 20/20 行全为 CRLF)。
// 装配是逐字复制工作区的,所以模板源自己必须先干净——这条判定就盯这里。

export const config = {
  shellMarkers: ['#!/bin/sh', '#!/usr/bin/env sh', '#!/bin/bash', '#!/usr/bin/env bash'],
};

export const checks = [
  {
    id: 'shell-lf',
    kind: 'structural',
    hint: '在 .gitattributes 锁 text eol=lf,再重新检出该文件;行尾的 \\r 会让解释器找不到 #!/bin/sh',
    floor: 1,
    face: ['templates/'],
    discover: (ctx) => ctx.all,
    run(ctx, corpus) {
      const out = [];
      for (const f of corpus) {
        let text;
        try {
          text = ctx.text(f);
        } catch {
          continue; // 二进制或不可读:不是本件的关切
        }
        const first = text.split(/\r?\n/, 1)[0];
        if (!config.shellMarkers.some((m) => first.startsWith(m))) continue;
        if (text.includes('\r')) {
          out.push({ file: f, loc: 1, msg: '壳脚本含 CR(CRLF 行尾)' });
        }
      }
      return out;
    },
  },
];
