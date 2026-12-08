// 本仓自加件自测:覆盖 native workflow pack 的完整性与英文正文约束。
//
// 夹具用的是**小规模合成包**(2 native + 1 stage + 1 host-dependent),下限由 ctx.config 给。
// 真名册住在 CAPABILITIES.json,本件不再持有名单副本,故夹具不必与真名册同步。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checks } from './native-workflow.mjs';

const check = checks[0];
const CONFIG = { nativeFloor: 2, nonNativeFloor: 2 };

function validFile(name) {
  const source = name === 'agent-workflow' ? 'skills/workflow/SKILL.md' : `skills/workflow/${name}/SKILL.md`;
  const route = name === 'agent-workflow' ? '\n## Route\n\n- Route work.\n' : '';
  return [
    '---',
    `name: ${name}`,
    'description: Explain and route coding work in English.',
    '---',
    `<!-- scaffold-stamp: agent-scaffold/${source}@{{template-commit}} -->`,
    '',
    '# Skill',
    '',
    '## When to use',
    '',
    '- Use this skill.',
    '',
    '## How to use',
    '',
    '1. Run the workflow.',
    route,
    '## Boundaries',
    '',
    '- Stop at the boundary.',
  ].join('\n');
}

function context(files, cfg = CONFIG) {
  return {
    config: cfg,
    all: Object.keys(files),
    files: (re) => Object.keys(files).filter((file) => re.test(file)),
    text: (file) => files[file],
    lines: (file) => files[file].split('\n'),
  };
}

function run(files) {
  const ctx = context(files);
  return check.run(ctx, check.discover(ctx));
}

const messages = (files) => run(files).map((item) => item.msg).join('\n');

function validPack() {
  return {
    'skills/workflow/SKILL.md': validFile('agent-workflow'),
    'skills/workflow/how/SKILL.md': validFile('how'),
    'templates/stage-skills/drill/SKILL.md': '# drill\n',
    'skills/workflow/CAPABILITIES.json': JSON.stringify({
      schemaVersion: 2,
      capabilities: [
        { id: 'route', asset: 'skills/workflow/SKILL.md', implementation: 'native', discovery: 'verified', dependencies: 'not-applicable', runtime: 'not-run', evidence: [] },
        { id: 'how', asset: 'skills/workflow/how/SKILL.md', implementation: 'native', discovery: 'verified', dependencies: 'not-applicable', runtime: 'not-run', evidence: [] },
        { id: 'requirements-clarification', asset: '.agents/skills/drill/SKILL.md', implementation: 'stage', discovery: 'not-run', dependencies: 'not-applicable', runtime: 'not-run', evidence: [] },
        { id: 'remote-event-ingestion', asset: null, implementation: 'host-dependent', discovery: 'unknown', dependencies: 'unknown', runtime: 'not-run', evidence: [] },
      ],
    }),
  };
}

const withMatrix = (mutate) => {
  const files = validPack();
  const matrix = JSON.parse(files['skills/workflow/CAPABILITIES.json']);
  mutate(matrix);
  files['skills/workflow/CAPABILITIES.json'] = JSON.stringify(matrix);
  return files;
};

test('native-workflow-pack:complete English pack passes', () => {
  assert.deepEqual(run(validPack()), []);
});

test('native-workflow-pack:declared native missing on disk fails', () => {
  const files = validPack();
  delete files['skills/workflow/how/SKILL.md'];
  assert.match(messages(files), /declared in the matrix but missing on disk/);
});

test('native-workflow-pack:skill on disk but undeclared fails', () => {
  const files = { ...validPack(), 'skills/workflow/extra/SKILL.md': validFile('extra') };
  assert.match(messages(files), /on disk but undeclared in the matrix/);
});

test('native-workflow-pack:Chinese body fails', () => {
  const files = validPack();
  files['skills/workflow/how/SKILL.md'] += '\n中文';
  assert.match(messages(files), /Skill body must be English/);
});

test('native-workflow-pack:wrong stamp path fails', () => {
  const files = validPack();
  files['skills/workflow/how/SKILL.md'] = files['skills/workflow/how/SKILL.md'].replace('workflow/how/SKILL.md', 'workflow/why/SKILL.md');
  assert.match(messages(files), /Stamp is missing/);
});

test('native-workflow-pack:legacy status field fails', () => {
  assert.match(messages(withMatrix((m) => { m.capabilities[0].status = 'native'; })), /legacy status field/);
});

test('native-workflow-pack:evidence states are validated', () => {
  assert.match(messages(withMatrix((m) => { m.capabilities[0].runtime = 'maybe'; })), /runtime state/);
});

test('native-workflow-pack:passed runtime requires evidence and prerequisites', () => {
  assert.match(messages(withMatrix((m) => { m.capabilities[0].runtime = 'passed'; })), /cannot be runtime passed/);
});

test('native-workflow-pack:native pack may not shrink below the floor', () => {
  const files = validPack();
  delete files['skills/workflow/how/SKILL.md'];
  const matrix = JSON.parse(files['skills/workflow/CAPABILITIES.json']);
  matrix.capabilities = matrix.capabilities.filter((e) => e.id !== 'how');
  files['skills/workflow/CAPABILITIES.json'] = JSON.stringify(matrix);
  // 文件与条目一起删:双向一致仍然成立,所以只剩数量下限能拦住这次收缩。
  assert.deepEqual(run(files).map((item) => item.msg), [
    'Native pack shrank to 1 skills (floor 2); narrow it only by changing the floor, with a reason.',
  ]);
});

test('native-workflow-pack:non-native capabilities may not shrink below the floor', () => {
  const shrunk = withMatrix((m) => { m.capabilities = m.capabilities.filter((e) => e.id !== 'requirements-clarification'); });
  assert.match(messages(shrunk), /Non-native capabilities shrank to 1 entries \(floor 2\)/);
});

test('native-workflow-pack:stage asset must resolve to a template directory', () => {
  const files = validPack();
  delete files['templates/stage-skills/drill/SKILL.md'];
  assert.match(messages(files), /templates\/stage-skills\/drill\/ does not exist/);
});

test('native-workflow-pack:host-dependent asset must exist when given', () => {
  const files = withMatrix((m) => {
    m.capabilities.find((e) => e.id === 'remote-event-ingestion').asset = 'templates/runtime/nope.mjs';
  });
  assert.match(messages(files), /asset does not exist: templates\/runtime\/nope\.mjs/);
});


test('native-workflow-pack: 元数据错误保留实际字段和行号，四类旧缺口均拒绝', () => {
  const file = 'skills/workflow/how/SKILL.md';
  for (const [replacement, loc] of [
    ['description: broken: mapping', 3],
    ['description: First.\ndescription: Second.', 4],
    ['description: true', 3],
    ['description: "Unclosed', 3],
  ]) {
    const files = validPack();
    const text = files[file].replace(/^description:.*$/m, replacement);
    const found = run({ ...files, [file]: text });
    assert.ok(found.some(item => item.file === file && item.field === 'description' && item.loc === loc), JSON.stringify(found));
  }
});

test('native-workflow-pack: 单双引号冒号及CRLF仍通过，metadata不放宽正文和印章', () => {
  const file = 'skills/workflow/how/SKILL.md';
  for (const value of ['"Explain: a task."', "'Explain: a task.'"]) {
    const files = validPack();
    const text = files[file].replace(/^description:.*$/m, `description: ${value}`).replaceAll('\n', '\r\n');
    assert.deepEqual(run({ ...files, [file]: text }), []);
  }
  const files = validPack();
  assert.match(messages({ ...files, [file]: files[file].replace('## Boundaries', '## Other') }), /Missing section: Boundaries/);
});

test('capability-evidence: static inventory cannot claim any runtime observation', () => {
  for (const runtime of ['passed', 'failed', 'blocked', 'unknown']) {
    const files = withMatrix(m => { m.capabilities[0] = {...m.capabilities[0], discovery:'verified', dependencies:'ready', runtime, evidence:['absent/evidence.txt']}; });
    assert.match(messages(files), /static inventory.*not-run/i, runtime);
  }
  assert.match(messages(withMatrix(m => { m.capabilities[0].evidence = ['absent/evidence.txt']; })), /static inventory.*empty evidence/i);
});
