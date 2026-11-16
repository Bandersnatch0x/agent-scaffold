// 本仓自加(不在装配模板内):README 阶段技能索引一致性的行为自测。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checks } from './readme-skill-list.mjs';

const check = checks[0];

const readme = [
  '# 仓',
  '',
  '| 阶段 | 技能 |',
  '| --- | --- |',
  '| A | [alpha-skill](templates/stage-skills/alpha-skill/SKILL.md) |',
  '| B | [beta-skill](templates/stage-skills/beta-skill/SKILL.md) |',
].join('\n');

function run(corpus, english = readme, chinese = readme) {
  const texts = { 'README.md': english, 'README-zh.md': chinese };
  const ctx = { config: check.config, lines: (rel) => (texts[rel] ?? '').split(/\r?\n/) };
  return check.run(ctx, corpus);
}

const corpus = ['templates/stage-skills/alpha-skill/SKILL.md', 'templates/stage-skills/beta-skill/SKILL.md'];

test('readme-skill-list:清单与目录一致时零发现', () => {
  assert.deepEqual(run(corpus), []);
});

test('readme-skill-list:新增技能未列进清单被报出', () => {
  const found = run([...corpus, 'templates/stage-skills/gamma-skill/SKILL.md']);
  assert.equal(found.length, 2);
  assert.match(found[0].msg, /gamma-skill 没列进阶段技能索引/);
  assert.deepEqual(found.map((item) => item.file), ['README.md', 'README-zh.md']);
});

test('readme-skill-list:清单里多出无目录的名字被报出', () => {
  const found = run(['templates/stage-skills/alpha-skill/SKILL.md']);
  assert.equal(found.length, 2);
  assert.match(found[0].msg, /beta-skill 没有对应的技能目录/);
});

test('readme-skill-list:只缺中文索引时定位中文 README', () => {
  const found = run(corpus, readme, '# 仓\n\n没有索引。');
  assert.equal(found.length, 1);
  assert.equal(found[0].file, 'README-zh.md');
  assert.match(found[0].msg, /找不到阶段技能索引/);
});

test('readme-skill-list:只认指向阶段资产的链接,不把说明里的代码名当技能', () => {
  const noisy = readme + '\n提到 `gamma-skill` 和 [路由](skills/workflow/SKILL.md)。\n';
  assert.deepEqual(run(corpus, noisy), []);
});
