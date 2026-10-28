// 本仓自加(不在装配模板内):技能形态判定的行为自测。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checks, config } from './skill-frontmatter.mjs';

const check = checks[0];

const good = [
  '---',
  'name: sample-skill',
  'description: "Do one thing when the user asks for it, and stop before the next thing."',
  '---',
  '',
  '# 样例',
  '',
  '## 何时使用',
  '',
  '- 场景一。',
  '',
  '## 怎么用',
  '',
  '1. 第一步。',
  '',
  '## 边界',
  '',
  '- 不做别的。',
].join('\n');

function run(map) {
  const ctx = {
    config,
    lines: (file) => {
      if (!(file in map)) throw new Error(`未预置语料:${file}`);
      return map[file].split(/\r?\n/);
    },
  };
  return check.run(ctx, Object.keys(map));
}

const at = (text, file = 'incubator/sample-skill/SKILL.md') => run({ [file]: text });

test('skill-frontmatter:合规技能零发现', () => {
  assert.deepEqual(at(good), []);
});

test('skill-frontmatter:英文技能正文三段合法', () => {
  const english = good
    .replace('# 样例', '# Example')
    .replace('## 何时使用', '## When to use')
    .replace('## 怎么用', '## How to use')
    .replace('## 边界', '## Boundaries');
  assert.deepEqual(at(english, 'templates/stage-skills/sample-skill/SKILL.md'), []);
});

test('skill-frontmatter:缺 frontmatter 报一处', () => {
  const found = at('# 没有 frontmatter\n## 何时使用\n## 怎么用\n## 边界');
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /缺少 frontmatter/);
});

test('skill-frontmatter:name 不合规被报出', () => {
  for (const bad of ['Sample-Skill', '-lead', 'tail-', 'double--dash', 'has_underscore']) {
    const text = good.replace('name: sample-skill', `name: ${bad}`);
    const found = at(text);
    assert.equal(found.length, 1, bad);
    assert.match(found[0].msg, /name「.+」不合规/, bad);
  }
});

test('skill-frontmatter:name 与目录名不一致被报出', () => {
  const found = at(good, 'incubator/other-dir/SKILL.md');
  assert.equal(found.length, 1);
  assert.match(found[0].msg, /目录名不一致/);
});

test('skill-frontmatter:description 缺、过长或含中文都被报出', () => {
  const missing = good.replace(/^description: .*$/m, '');
  assert.match(at(missing)[0].msg, /缺少 description/);

  const long = good.replace(/^description: .*$/m, `description: "${'x'.repeat(1025)}"`);
  assert.match(at(long)[0].msg, /超过 1024/);

  const chinese = good.replace(/^description: .*$/m, 'description: "当用户要求时做一件事"');
  assert.match(at(chinese)[0].msg, /含中日韩字符/);
});

test('skill-frontmatter:三段正文缺一段就报', () => {
  for (const section of ['何时使用', '怎么用', '边界']) {
    const text = good.replace(new RegExp(`^## ${section}$`, 'm'), '## 别的小节');
    const found = at(text);
    assert.equal(found.length, 1, section);
    assert.match(found[0].msg, new RegExp(`正文缺少「${section}」段`));
  }
});

test('skill-frontmatter:残留槽位与装配指引被报出', () => {
  const withSlot = `${good}\n\n{{skill-name}}\n`;
  assert.match(at(withSlot)[0].msg, /残留 \{\{槽位\}\}/);

  const withGuide = `${good}\n\n<!-- 装配指引:填毕删除 -->\n`;
  assert.match(at(withGuide)[0].msg, /装配指引/);
});

test('skill-frontmatter:description 的引号成对时才剥,不成对按原文算', () => {
  const quoted = good.replace(/^description: .*$/m, 'description: "both ends quoted, still fine"');
  assert.deepEqual(at(quoted), []);
  const bare = good.replace(/^description: .*$/m, 'description: bare english without quotes is fine');
  assert.deepEqual(at(bare), []);
});
