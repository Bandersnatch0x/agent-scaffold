// 本仓自加件自测:覆盖 native workflow pack 的完整性与英文正文约束。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { checks, config } from './native-workflow.mjs';

const check = checks[0];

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

function context(files) {
  return {
    config,
    files: (re) => Object.keys(files).filter((file) => re.test(file)),
    text: (file) => files[file],
    lines: (file) => files[file].split('\n'),
  };
}

function run(files) {
  const ctx = context(files);
  return check.run(ctx, check.discover(ctx));
}

function validPack() {
  const files = Object.fromEntries(config.requiredFiles.filter((file) => file.endsWith('SKILL.md')).map((file) => {
    const name = file === 'skills/workflow/SKILL.md' ? 'agent-workflow' : file.split('/').at(-2);
    return [file, validFile(name)];
  }));
  files['skills/workflow/CAPABILITIES.json'] = JSON.stringify({
    schemaVersion: 1,
    capabilities: config.expectedSkills.map((asset) => ({ id: asset, asset, status: 'native' })),
  });
  return files;
}

test('native-workflow-pack:complete English pack passes', () => {
  assert.deepEqual(run(validPack()), []);
});

test('native-workflow-pack:missing leaf fails closed', () => {
  const files = validPack();
  delete files['skills/workflow/how/SKILL.md'];
  assert.match(run(files)[0].msg, /Missing native workflow file/);
});

test('native-workflow-pack:Chinese body fails', () => {
  const files = validPack();
  files['skills/workflow/how/SKILL.md'] += '\n中文';
  assert.match(run(files).map((item) => item.msg).join('\n'), /Skill body must be English/);
});

test('native-workflow-pack:wrong stamp path fails', () => {
  const files = validPack();
  files['skills/workflow/how/SKILL.md'] = files['skills/workflow/how/SKILL.md'].replace('workflow/how/SKILL.md', 'workflow/why/SKILL.md');
  assert.match(run(files).map((item) => item.msg).join('\n'), /Stamp is missing/);
});

test('native-workflow-pack:unexpected file fails', () => {
  const files = { ...validPack(), 'skills/workflow/extra/SKILL.md': validFile('extra') };
  assert.match(run(files).map((item) => item.msg).join('\n'), /Unexpected native workflow file/);
});
