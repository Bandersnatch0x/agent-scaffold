// 本仓自加:技能元数据子集及既有公开判定、装配输出的回归。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createContext } from '../validate.mjs';
import { assemble } from './assembler.mjs';
import * as native from './native-workflow.mjs';
import * as stage from './skill-frontmatter.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const TARGETS = [
  { module: native, file: 'skills/workflow/how/SKILL.md' },
  { module: stage, file: 'templates/stage-skills/build/SKILL.md' },
];
const BAD = [
  ['ambiguous-colon', 'description: broken: mapping'],
  ['duplicate-key', 'description: First description.\ndescription: Second description.'],
  ['non-string', 'description: true'],
  ['bad-quote', 'description: "Unclosed description.'],
];
function findings(module, file, text) {
  const base = createContext(ROOT, undefined, module.config);
  const ctx = { ...base, lines: name => name === file ? text.split(/\r?\n/) : base.lines(name) };
  return module.checks[0].run(ctx, module.checks[0].discover(ctx));
}
for (const { module, file } of TARGETS) {
  const original = readFileSync(join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
  for (const [id, line] of BAD) {
    test(`existing-gap: ${file} description ${id}`, () => {
      const changed = original.replace(/^description:.*$/m, line);
      assert.notEqual(changed, original);
      const actual = findings(module, file, changed);
      assert.notDeepEqual(actual, [], `${file} description 预期拒绝但实际无发现`);
      assert.ok(actual.some(item => item.file === file && /description/i.test(item.msg) && Number.isInteger(item.loc)), JSON.stringify(actual));
    });
  }
  const positives = [
    ['existing-LF', original],
    ['existing-CRLF', original.replaceAll('\n', '\r\n')],
    ['quoted-double-colon', original.replace(/^description:.*$/m, 'description: "Explain: a supported task."')],
    ['quoted-single-colon', original.replace(/^description:.*$/m, "description: 'Explain: a supported task.'")],
  ];
  for (const [id, text] of positives) test(`existing-control: ${file} ${id}`, () => assert.deepEqual(findings(module, file, text), []));
}
const document = extra => `---\nname: sample\ndescription: Explain a task.\n${extra}---\n# Sample\n`;
const CC = Array.from({ length: 0x110000 }, (_, cp) => cp)
  .filter(cp => /\p{Cc}/u.test(String.fromCodePoint(cp)));
const codePointName = cp => `U+${cp.toString(16).toUpperCase().padStart(4, '0')}`;

test('metadata: Unicode Cc参数集合完整', () => assert.equal(CC.length, 65));
for (const cp of CC) test(`metadata: 拒绝Unicode Cc ${codePointName(cp)}`, async () => {
  const { parseSkillFrontmatter: parse } = await import('./skill-metadata.mjs');
  for (const field of ['name', 'description', 'argument-hint']) {
    for (const raw of [JSON.stringify(`a${String.fromCodePoint(cp)}b`), `"a\\u${cp.toString(16).padStart(4, '0')}b"`]) {
      const text = field === 'argument-hint' ? document(`${field}: ${raw}\n`)
        : document('').replace(new RegExp(`^${field}:.*$`, 'm'), `${field}: ${raw}`);
      const result = parse(text);
      assert.equal(result.present, true);
      assert.ok(result.errors.some(item => item.field === field && Number.isInteger(item.loc)),
        `${codePointName(cp)} ${field} ${JSON.stringify(raw)} 预期拒绝但实际无发现`);
      assert.equal(Object.hasOwn(result.fields, field), false);
    }
  }
});
for (const cp of [0x7f, 0x80, 0x9f]) test(`metadata: 公开入口拒绝边界 ${codePointName(cp)}`, () => {
  for (const { module, file } of [...TARGETS, { module: stage, file: 'skills/setup/SKILL.md' }]) {
    const original = readFileSync(join(ROOT, file), 'utf8');
    for (const raw of [JSON.stringify(`a${String.fromCodePoint(cp)}b`), `"a\\u${cp.toString(16).padStart(4, '0')}b"`]) {
      const actual = findings(module, file, original.replace(/^description:.*$/m, `description: ${raw}`));
      assert.ok(actual.some(item => item.file === file && item.field === 'description' && Number.isInteger(item.loc)),
        `${file} ${codePointName(cp)} ${JSON.stringify(raw)} 预期拒绝但实际无发现`);
    }
  }
});
test('metadata: 非Cc字符和Markdown正文不改变首块字段', async () => {
  const { parseSkillFrontmatter: parse } = await import('./skill-metadata.mjs');
  const bodies = ['\n---\nMore instructions.\n', '\n## Body\n---\nname: other\ndescription: other\n---\n',
    '\n## Example\n```yaml\n---\nname: example\ndescription: Example metadata.\n---\n```\n'];
  for (const value of ['Explain a task.', 'Read café Ω 🚀 a b­b.', 'Read a task.']) {
    for (const raw of [value, JSON.stringify(value), `'${value}'`]) {
      const first = document('').replace('description: Explain a task.', `description: ${raw}`);
      for (const body of bodies) for (const newline of ['\n', '\r\n']) {
        const text = (first + body).replaceAll('\n', newline);
        assert.deepEqual(parse(text).errors, []);
        assert.deepEqual(parse(text).fields, { name: 'sample', description: value });
        for (const { module, file } of [...TARGETS, { module: stage, file: 'skills/setup/SKILL.md' }]) {
          const original = readFileSync(join(ROOT, file), 'utf8').replaceAll('\r\n', '\n');
          const changed = (original.replace(/^description:.*$/m, `description: ${raw}`) + body).replaceAll('\n', newline);
          assert.deepEqual(findings(module, file, changed), []);
        }
      }
    }
  }
  assert.deepEqual(parse(document('argument-hint: "中文 café Ω 🚀"\n')).errors, []);
});

test('metadata: 四字段类型、单行scalar和失败关闭', async () => {
  const { parseSkillFrontmatter: parse } = await import('./skill-metadata.mjs');
  const cases = [
    ['description', '"Explain: a task."', 'Explain: a task.'],
    ['description', "'Explain: a task.'", 'Explain: a task.'],
    ['description', "'Read the user''s task.'", "Read the user's task."],
    ['description', '"Use \\"quoted\\" text."', 'Use "quoted" text.'],
    ['description', 'https://example.invalid/path', 'https://example.invalid/path'],
    ['description', 'Explain a task. # note', 'Explain a task.'],
    ['description', '"true" # string', 'true'],
    ['description', "'42'", '42'],
    ['name', '"sample"', 'sample'],
    ['name', "'sample'", 'sample'],
    ['argument-hint', '"<task> | <path>"', '<task> | <path>'],
    ['argument-hint', "'<task>'", '<task>'],
    ['argument-hint', '<task>', '<task>'],
    ['disable-model-invocation', 'true', true],
    ['disable-model-invocation', 'false # note', false],
  ];
  for (const [field, raw, expected] of cases) {
    const text = ['name', 'description'].includes(field) ? document('').replace(new RegExp(`^${field}:.*$`, 'm'), `${field}: ${raw}`) : document(`${field}: ${raw}\n`);
    const result = parse(text);
    assert.deepEqual(result.errors, [], `${field}: ${raw}`);
    assert.equal(result.fields[field], expected);
  }
  const invalid = [
    ['description', ''], ['description', ' # empty'], ['description', "''"], ['description', '"  "'],
    ['description', 'false'], ['description', 'null'], ['description', '~'], ['description', 'yes'], ['description', 'OFF'],
    ['description', '42'], ['description', '-1.5e2'], ['description', '0xFF'], ['description', '.nan'], ['description', '2026-12-03'],
    ['description', 'broken: mapping'], ['description', 'broken:'], ['description', '"unclosed'], ['description', "'unclosed"],
    ['description', '"closed" tail'], ['description', "'closed' tail"], ['description', '"bad\\q"'],
    ['description', '"line\\nfeed"'], ['description', '|'], ['description', '>'], ['description', '[one]'], ['description', '{one: two}'],
    ['description', '&anchor value'], ['description', '*alias'], ['description', '!tag value'], ['description', '`value'],
    ['argument-hint', 'true'], ['disable-model-invocation', '"true"'], ['disable-model-invocation', 'yes'], ['disable-model-invocation', 'True'],
  ];
  for (const [field, raw] of invalid) {
    const text = field === 'description' ? document('').replace('description: Explain a task.', `description: ${raw}`) : document(`${field}: ${raw}\n`);
    const result = parse(text);
    assert.ok(result.errors.some(item => item.field === field && item.loc >= 2), `${field}: ${raw}: ${JSON.stringify(result)}`);
  }
  for (const extra of ['description: Again.\n', 'unknown-key: value\n', '  name: nested\n', '\tname: tab\n', '- sequence\n']) assert.ok(parse(document(extra)).errors.length, extra);
  assert.equal(parse('No frontmatter').present, false);
  assert.equal(parse('---\nname: sample').present, false);
  assert.ok(parse(document('').replace('name: sample', '')).errors.some(item => item.field === 'name'));
  assert.ok(parse(document('').replace('description: Explain a task.', '')).errors.some(item => item.field === 'description'));
  assert.deepEqual(parse(document('# comment\n\n')).errors, []);
});

test('metadata: 契约拒绝tab、裸CR、BOM及不支持的文档语法', async () => {
  const { parseSkillFrontmatter: parse } = await import('./skill-metadata.mjs');
  for (const text of [
    document('').replace('description: ', 'description:\t'),
    document('').replace('Explain a task.', 'Explain\ra task.'),
    document('# comment\ttext\n'),
    document('...\n'), document('%YAML 1.2\n'), document('? key\n'),
  ]) assert.ok(parse(text).errors.length, JSON.stringify(text));
  for (const text of ['﻿' + document(''), document('').replaceAll('\n', '\r'), document('').replace(/^---/, ' ---')]) {
    assert.equal(parse(text).present, false, JSON.stringify(text));
  }
  const duplicate = parse(document('description: Again.\n'));
  assert.deepEqual(duplicate.errors, [{ field: 'description', loc: 4, msg: 'description: 重复字段' }]);
  assert.equal(parse(document('')).fields.description, 'Explain a task.');
});

test('metadata: 真实CRLF文件及有空格目录，实际装配输出共用规则', async (t) => {
  const { parseSkillFrontmatter: parse } = await import('./skill-metadata.mjs');
  const scratch = join(ROOT, '.scratch');
  mkdirSync(scratch, { recursive: true });
  const output = mkdtempSync(join(scratch, 'frontmatter with spaces '));
  t.after(() => rmSync(output, { recursive: true, force: true }));
  const walk = dir => readdirSync(dir, { withFileTypes: true }).flatMap(item => item.isDirectory() ? walk(join(dir, item.name)) : [join(dir, item.name)]);
  const inputs = [...walk(join(ROOT, 'skills/workflow')), ...walk(join(ROOT, 'templates/stage-skills')), join(ROOT, 'skills/setup/SKILL.md'), join(ROOT, 'templates/skill/verify/SKILL.md')].filter(path => path.endsWith('SKILL.md'));
  for (const [index, path] of inputs.entries()) {
    const text = assemble(readFileSync(path, 'utf8'), { slots: { 'template-commit': 'a4daa2c+dirty', 'template-source': 'C:/fixture source' } });
    const dest = join(output, `skill ${index}.md`);
    writeFileSync(dest, text.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n'), { flag: 'wx' });
    const actual = readFileSync(dest, 'utf8');
    assert.ok(actual.includes('\r\n'), dest);
    assert.deepEqual(parse(actual).errors, [], relative(ROOT, path));
  }
  assert.equal(inputs.length, 38);
  const skeleton = assemble(readFileSync(join(ROOT, 'templates/skill/SKILL.md'), 'utf8'), { slots: { 'skill-name': 'sample', 'skill-description': JSON.stringify('Explain: a task.'), 'template-commit': 'a4daa2c', 'when-to-use': '- A task.', 'how-to-use': '1. Read the task.', boundaries: '- No edits.' } });
  const dest = join(output, 'assembled skeleton SKILL.md');
  writeFileSync(dest, skeleton.replaceAll('\r\n', '\n').replaceAll('\n', '\r\n'), { flag: 'wx' });
  assert.deepEqual(parse(readFileSync(dest, 'utf8')).errors, []);
  assert.equal(parse(readFileSync(dest, 'utf8')).fields.description, 'Explain: a task.');
  const setup = createContext(ROOT, undefined, stage.config);
  assert.ok(stage.checks[0].discover(setup).includes('skills/setup/SKILL.md'));
  const badSetup = readFileSync(join(ROOT, 'skills/setup/SKILL.md'), 'utf8').replace(/^description:.*$/m, 'description: broken: mapping');
  assert.ok(findings(stage, 'skills/setup/SKILL.md', badSetup).some(item => item.file === 'skills/setup/SKILL.md' && /description/.test(item.msg)));
});
