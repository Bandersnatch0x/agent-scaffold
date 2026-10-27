// 本仓自加(不在装配模板内):README 挂载清单一致性的行为自测。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checks } from './readme-skill-list.mjs';

const check = checks[0];

const readme = [
  '# 仓',
  '',
  '```powershell',
  "foreach ($n in 'alpha-skill','beta-skill') {",
  '  $t = "x\\$n"',
  '}',
  '```',
].join('\n');

function run(corpus, readmeText = readme) {
  const ctx = { config: check.config, lines: (rel) => (rel === 'README.md' ? readmeText.split(/\r?\n/) : []) };
  return check.run(ctx, corpus);
}

const corpus = ['incubator/alpha-skill/SKILL.md', 'incubator/beta-skill/SKILL.md'];

test('readme-skill-list:清单与目录一致时零发现', () => {
  assert.deepEqual(run(corpus), []);
});

test('readme-skill-list:新增技能未列进清单被报出', () => {
  const found = run([...corpus, 'incubator/gamma-skill/SKILL.md']);
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /gamma-skill 没列进挂载清单/);
});

test('readme-skill-list:清单里多出无目录的名字被报出', () => {
  const found = run(['incubator/alpha-skill/SKILL.md']);
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /beta-skill 没有对应的技能目录/);
});

test('readme-skill-list:找不到 foreach 行按发现面损坏报', () => {
  const found = run(corpus, '# 仓\n\n没有清单。');
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /找不到阶段技能挂载清单/);
});

test('readme-skill-list:只认清单元内的合法技能名', () => {
  const noisy = [
    '```powershell',
    "foreach ($n in 'alpha-skill','beta-skill') {",
    '  $t = "D:\\code_space\\agent-scaffold\\incubator\\$n"',
    '}',
    '```',
  ].join('\n');
  assert.deepEqual(run(corpus, noisy), []);
});
