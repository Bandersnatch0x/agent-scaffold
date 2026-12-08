// 本仓自加:只校验本仓四字段、单层单行scalar的技能元数据子集。
const KEYS = new Set(['name', 'description', 'disable-model-invocation', 'argument-hint']);
const CONTROL = /[\x00-\x1f\x7f-\x9f]/;
const NUMBER = /^[+-]?(?:0[xob][\da-f_]+|(?:\d[\d_]*\.?[\d_]*|\.\d[\d_]*)(?:e[+-]?\d+)?)$/i;
const RESERVED = /^(?:true|false|yes|no|on|off|null|~|[+-]?\.(?:inf|nan))$/i;
const DATE = /^\d{4}-\d{2}-\d{2}(?:[Tt ].*)?$/;

function scalar(raw, key) {
  if (key === 'disable-model-invocation') {
    const value = raw.replace(/[ \t]+#.*$/, '').trim();
    if (!/^(true|false)$/.test(value)) throw new Error('须为未引号的true或false');
    return value === 'true';
  }
  let value;
  if (raw.startsWith('"')) {
    const match = /^("(?:[^"\\]|\\.)*")(?:[ \t]+#.*)?$/.exec(raw);
    if (!match) throw new Error('双引号未闭合或引号后有不支持的内容');
    try { value = JSON.parse(match[1]); }
    catch { throw new Error('双引号仅支持JSON兼容转义'); }
  } else if (raw.startsWith("'")) {
    const match = /^'((?:[^']|'')*)'(?:[ \t]+#.*)?$/.exec(raw);
    if (!match) throw new Error('单引号未闭合或引号后有不支持的内容');
    value = match[1].replaceAll("''", "'");
  } else {
    value = raw.replace(/^#.*$|[ \t]+#.*$/, '').trim();
    if (RESERVED.test(value) || NUMBER.test(value) || DATE.test(value)) throw new Error('须为字符串，非字符串scalar须加引号');
    if (/:(?:\s|$)/.test(value)) throw new Error('plain scalar含歧义冒号，须加引号');
    if (/[\[\]{}]/.test(value) || /^[!&*|>@`%#,?]|^[-:](?:\s|$)/.test(value)) throw new Error('不支持集合、引用、标签、块scalar或保留起始符号');
  }
  if (!value.trim() || CONTROL.test(value)) throw new Error('须为非空字符串且不含控制字符');
  return value;
}

export function parseSkillFrontmatter(text) {
  const lines = String(text ?? '').split(/\r?\n/);
  const end = lines.findIndex((line, index) => index > 0 && /^--- *$/.test(line));
  if (!/^--- *$/.test(lines[0]) || end < 0) return { present: false, fields: {}, errors: [] };
  let fields = {};
  const errors = [], seen = new Set();
  for (let index = 1; index < end; index++) {
    const line = lines[index];
    const match = /^([a-z][a-z0-9-]*):(?: +(.*)| *)$/.exec(line);
    const key = match?.[1] ?? line.trim().split(':')[0];
    const fail = msg => errors.push({ field: key, loc: index + 1, msg: `${key}: ${msg}` });
    if (CONTROL.test(line)) { fail('不支持制表符、裸CR或控制字符'); continue; }
    if (!line.trim() || line.startsWith('#')) continue;
    if (!match) { fail('只支持列0的单层字段和单行scalar'); continue; }
    if (!KEYS.has(key)) { fail('未知字段'); continue; }
    if (seen.has(key)) { fail('重复字段'); continue; }
    seen.add(key);
    try { fields = { ...fields, [key]: scalar((match[2] ?? '').trim(), key) }; }
    catch (error) { fail(error.message); }
  }
  for (const key of ['name', 'description']) if (!seen.has(key)) errors.push({ field: key, loc: 1, msg: `缺少 ${key}` });
  return { present: true, fields, errors };
}
