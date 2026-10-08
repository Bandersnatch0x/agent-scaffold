// 本仓自加(不在装配模板内):开票声明的行为自测。
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { issuePreflight } from './issue-preflight.mjs';

test('issue-preflight:合规声明通过并公示候选票', () => {
  const result = issuePreflight('## 范围\n既有票核对: 已比对 #34、#35，本票补充记录机制。', [
    { number: 34, url: 'https://example.com/team/repo/issues/34' },
  ]);
  assert.equal(result.ok, true);
  assert.match(result.message, /\[#34\]\(https:\/\/example\.com\/team\/repo\/issues\/34\)/);
  assert.match(result.message, /不能保证票据没有重叠/);
});

for (const body of ['', '正文只有 #34，没有声明行。', '前缀既有票核对: 无覆盖']) {
  test(`issue-preflight:缺失声明行失败 ${JSON.stringify(body)}`, () => {
    const result = issuePreflight(body, []);
    assert.equal(result.ok, false);
    assert.match(result.message, /缺少.*既有票核对:/);
    assert.match(result.message, /请.*正文.*既有票核对:.*#34.*无覆盖/);
  });
}

for (const body of ['既有票核对:', '既有票核对: \t', '既有票核对:\n#34', '既有票核对: 已检查']) {
  test(`issue-preflight:声明行没有有效结论失败 ${JSON.stringify(body)}`, () => {
    const result = issuePreflight(body, []);
    assert.equal(result.ok, false);
    assert.match(result.message, /结论/);
    assert.match(result.message, /请.*正文.*既有票核对:.*#34.*无覆盖/);
  });
}

for (const body of ['既有票核对: #34', '既有票核对: 无覆盖', '范围\r\n既有票核对: 无覆盖\r\n验收', '既有票核对:\n既有票核对: #35']) {
  test(`issue-preflight:票号或无覆盖结论通过 ${JSON.stringify(body)}`, () => {
    assert.equal(issuePreflight(body, []).ok, true);
  });
}

test('issue-preflight:空候选集不代替声明检查', () => {
  assert.equal(issuePreflight('', []).ok, false);
  const result = issuePreflight('既有票核对: 无覆盖', []);
  assert.equal(result.ok, true);
  assert.match(result.message, /候选票.*\n.*无/);
});

test('issue-preflight:候选去重排序且保留跨仓同号，不修改输入', () => {
  const candidates = Object.freeze([
    Object.freeze({ number: 35, url: 'https://example.com/team/repo/issues/35' }),
    Object.freeze({ number: 34, url: 'https://example.com/team/repo/issues/34' }),
    Object.freeze({ number: 34, url: 'https://example.com/team/other/issues/34' }),
    Object.freeze({ number: 35, url: 'https://example.com/team/repo/issues/35' }),
  ]);
  const result = issuePreflight('', candidates);
  assert.equal(result.ok, false);
  assert.deepEqual(result.message.split('\n').filter((line) => line.startsWith('- [')), [
    '- [#34](https://example.com/team/other/issues/34)',
    '- [#34](https://example.com/team/repo/issues/34)',
    '- [#35](https://example.com/team/repo/issues/35)',
  ]);
});
