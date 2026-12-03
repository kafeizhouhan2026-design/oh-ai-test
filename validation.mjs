// Validator for the keywords used by the bundled Draft 2020-12 schemas.
const types = {
  object: value => value !== null && typeof value === 'object' && !Array.isArray(value),
  array: Array.isArray,
  string: value => typeof value === 'string',
  number: Number.isFinite,
  integer: Number.isInteger,
  boolean: value => typeof value === 'boolean',
  null: value => value === null,
};
function equal(a, b) {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object' ||
      Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length &&
    keys.every(key => Object.hasOwn(b, key) && equal(a[key], b[key]));
}
function isDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
export function validate(schema, value, path = '$', partial = false) {
  const errors = [];
  const fail = message => errors.push(path + ' · ' + message);
  const check = (rule, input, at = path) => errors.push(...validate(rule, input, at, partial));
  if (schema === false) return [path + ' · 当前状态不允许此字段'];
  if (schema === true || schema === undefined) return errors;
  if (schema.type && ![schema.type].flat().some(type => types[type](value))) {
    return [path + ' · 类型不符'];
  }
  if (Object.hasOwn(schema, 'const') && !equal(value, schema.const)) fail('固定值不符');
  if (schema.enum && !schema.enum.some(item => equal(item, value))) fail('请选择有效值');
  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) fail('格式不符');
    if (schema.format === 'date' && !isDate(value)) fail('日期无效');
    if (!(partial && value === '') && [...value].length < schema.minLength) fail('不能为空');
  }
  if (typeof value === 'number' && (value < schema.minimum || value > schema.maximum)) {
    fail('超出允许范围');
  }
  if (Array.isArray(value)) {
    if (value.length > schema.maxItems) fail('记录数量超出允许范围');
    if (schema.uniqueItems && value.some((item, index) =>
      value.slice(0, index).some(other => equal(item, other)))) fail('存在重复记录');
    if (schema.items) value.forEach((item, index) => check(schema.items, item, path + '[' + index + ']'));
    if (schema.contains) {
      const count = value.filter(item => !validate(schema.contains, item).length).length;
      if (count < (schema.minContains ?? 1) || count > schema.maxContains) {
        const key = Object.keys(schema.contains.properties ?? {})[0];
        fail(key ? '重复 ' + key + ' ' + schema.contains.properties[key].const : '记录组合不符');
      }
    }
  }
  if (types.object(value)) {
    if (Object.keys(value).length > schema.maxProperties) fail('当前状态不允许这些记录');
    for (const key of partial ? [] : schema.required ?? []) {
      if (!Object.hasOwn(value, key)) fail('缺少 ' + key);
    }
    for (const [key, item] of Object.entries(value)) {
      const rule = Object.hasOwn(schema.properties ?? {}, key) ? schema.properties[key] : schema.additionalProperties;
      check(rule, item, path + '.' + key);
    }
  }
  for (const rule of schema.allOf ?? []) check(rule, value);
  if (schema.if) check(validate(schema.if, value).length ? schema.else : schema.then, value);
  return errors;
}

export function validateCase(schema, record) {
  const errors = validate(schema, record);
  if (errors.length) return errors;
  let previousDate = record.visit_date;
  let previousNumber = 0;
  for (const followUp of record.follow_ups) {
    if (followUp.follow_up_date < previousDate || followUp.follow_up_no <= previousNumber) {
      errors.push('follow_ups · 随访日期须依时间排列且不早于就诊，序号须递增');
      break;
    }
    previousDate = followUp.follow_up_date;
    previousNumber = followUp.follow_up_no;
  }
  return errors;
}
