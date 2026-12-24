// 本仓自加(不在装配模板内):P19「会话接续」的回归样例。
//
// 为什么要有这一支:2026-12-08 的隔离实验证明 P19 三步在对抗场景下成立
// (新会话选现行决策、拒废止决策与旧授权、未闭合 attempt 给 reconcile、不越界读私有目录),
// 但 `grep 'P19|会话接续' scripts/` 零命中——删掉节里任何一句,门禁仍然全绿。
// 票面「现有机制已满足时只保留回归样例」要的就是这一格。
//
// 边界:这里判的是锚点句在不在、步骤数对不对,不是语义对不对。
// 锚点句原样子串匹配,所以动到锚点里的字就会报出;锚点之外的改写不报。
// 语义改写那一层由人审覆盖;机器只防「整句静默消失」和「步骤被削」。
//
// 行为面不在这里重复:未闭合 attempt 被拒重放、已闭合 attempt 不被覆盖,
// 已由 task-record.test.mjs 覆盖(第二次 start 退 2;闭合后 finish 退 2)。

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
// 对应关系与 agents-parity 的族表同一份:模板件与实例件必须一起改。
const PAIR = {
  template: 'templates/agents/execution.md',
  instance: 'docs/agents/execution.md',
};
const HEADING = '### P19 会话接续';
const STEPS = 3;
// 三步各取两句载荷最重的锚点;少一句就说明接续内容被削过。
const ANCHORS = [
  '先读摘要和决策点',
  '不扫描无关项目或他人的会话',
  '不要重做证据充分且仍有效的完成项',
  '也不要把旧自报直接当证明',
  '必要能力缺失时明确说明',
  '不伪造旧进程仍活着',
];

/** 取标题下的正文,到下一个同级或更高级标题为止;找不到返回 null。 */
export function sectionBody(text, heading) {
  const lines = String(text ?? '').split(/\r?\n/);
  const start = lines.findIndex((line) => line.trim() === heading);
  if (start === -1) return null;
  const level = /^#+/.exec(heading)[0].length;
  const rest = lines.slice(start + 1);
  const end = rest.findIndex((line) => {
    // 与上面 line.trim() === heading 对称:缩进的标题也算标题,
    // 否则「缩进了下一节标题」会让本节吞掉下一节正文,步骤数虚高。
    const hit = /^\s*(#+)\s/.exec(line);
    return hit !== null && hit[1].length <= level;
  });
  return (end === -1 ? rest : rest.slice(0, end)).join('\n');
}

test('会话接续:模板与实例的 P19 三步与锚点句完整', () => {
  for (const rel of [PAIR.template, PAIR.instance]) {
    const body = sectionBody(readFileSync(join(REPO, rel), 'utf8'), HEADING);
    assert.ok(body !== null, `${rel} 缺「${HEADING}」节`);
    const numbered = body.split(/\r?\n/).filter((line) => /^\d+\.\s/.test(line));
    assert.equal(numbered.length, STEPS, `${rel} 的 P19 步骤数为 ${numbered.length},应为 ${STEPS}`);
    for (const anchor of ANCHORS) {
      assert.ok(body.includes(anchor), `${rel} 的 P19 缺锚点句「${anchor}」`);
    }
  }
});

test('会话接续:定位器认得出删句,也停得在下一节前', () => {
  const text = `${HEADING}\n1. 甲先读摘要和决策点\n2. 乙\n3. 丙\n### P20 别的\n1. 无关`;
  assert.equal(sectionBody(text, HEADING), '1. 甲先读摘要和决策点\n2. 乙\n3. 丙');
  assert.equal(sectionBody(text, HEADING).includes('无关'), false);
  assert.equal(sectionBody(text.replace('先读摘要和决策点', '先读别处'), HEADING).includes('先读摘要和决策点'), false);
  // 回归:下一节标题被缩进时也必须停住。定位起点用 trim() 判等,终点若只认行首,
  // 本节就会吞掉下一节正文,步骤数虚高(实测 3 → 6)。
  const indented = `${HEADING}\n1. 甲\n2. 乙\n3. 丙\n  ### P20 别的\n1. 无关\n2. 也无关`;
  assert.equal(sectionBody(indented, HEADING), '1. 甲\n2. 乙\n3. 丙');
  assert.equal(sectionBody('## 别的\n1. 甲', HEADING), null);
});
