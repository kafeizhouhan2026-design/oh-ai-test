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
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value) || value.startsWith('0000')) return false;
  const date = new Date(value + 'T00:00:00Z');
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}
function inspect(schema, value, path, partial) {
  const errors = [];
  const fail = (message, target = path) => errors.push({ path: target, message });
  const check = (rule, input, at = path) => errors.push(...inspect(rule, input, at, partial));
  if (schema === false) {
    fail('当前状态不允许此记录。请核对状态，或确认后调整此记录。');
    return errors;
  }
  if (schema === true || schema === undefined) return errors;
  if (schema.type && ![schema.type].flat().some(type => types[type](value))) {
    fail(schema.type === 'integer' ? '必须为整数，请重新填写。' : '数值或记录类型无效，请重新填写。');
    return errors;
  }
  if (Object.hasOwn(schema, 'const') && !equal(value, schema.const)) fail('此值与当前状态不符，请核对并调整。');
  if (schema.enum && !schema.enum.some(item => equal(item, value))) fail('此选项与当前记录不符，请重新选择。');
  if (typeof value === 'string') {
    if (schema.pattern && !new RegExp(schema.pattern).test(value)) fail('格式不符，请按字段要求重新填写。');
    if (schema.format === 'date' && !isDate(value)) fail('日期无效，请选择有效日期。');
    if (!(partial && value === '') && [...value].length < schema.minLength) fail('内容为空，请填写。');
  }
  if (typeof value === 'number' && (value < schema.minimum || value > schema.maximum)) {
    const limit = value < schema.minimum ? '不得小于 ' + schema.minimum : '不得大于 ' + schema.maximum;
    fail(limit + '，请核对后修改。');
  }
  if (Array.isArray(value)) {
    if (value.length > schema.maxItems) {
      const message = value.includes('NONE') ? '“无”不能与其他诊断同时选择，请核对诊断。'
        : schema.maxItems === 0 ? '当前状态不允许这些记录，请核对状态和已录内容。'
        : '最多可录入 ' + schema.maxItems + ' 项，请核对重复或多余条目。';
      if (schema.maxItems === 0) {
        value.forEach((_, index) => fail(message, path + '[' + index + ']'));
      } else fail(message);
    }
    if (schema.uniqueItems && value.some((item, index) =>
      value.slice(0, index).some(other => equal(item, other)))) fail('存在重复记录，请核对并处理重复条目。');
    if (schema.items) value.forEach((item, index) => check(schema.items, item, path + '[' + index + ']'));
    if (schema.contains) {
      const matches = value.flatMap((item, index) => inspect(schema.contains, item, '$', false).length ? [] : [index]);
      if (matches.length > schema.maxContains) {
        for (const index of matches) fail('此位置有重复记录，请核对并处理重复条目。', path + '[' + index + ']');
      } else if (matches.length < (schema.minContains ?? 1)) {
        fail('记录组合不符，请核对条目。');
      }
    }
  }
  if (types.object(value)) {
    if (Object.keys(value).length > schema.maxProperties) {
      for (const key of Object.keys(value)) {
        fail('当前状态不允许此记录，请核对牙齿状态和已录内容。', path + '.' + key);
      }
    }
    for (const key of partial ? [] : schema.required ?? []) {
      if (!Object.hasOwn(value, key)) fail('此项必填，请补充。', path + '.' + key);
    }
    for (const [key, item] of Object.entries(value)) {
      const rule = Object.hasOwn(schema.properties ?? {}, key) ? schema.properties[key] : schema.additionalProperties;
      check(rule, item, path + '.' + key);
    }
  }
  for (const rule of schema.allOf ?? []) check(rule, value);
  if (schema.if) check(inspect(schema.if, value, '$', false).length ? schema.else : schema.then, value);
  return errors;
}

const format = ({ path, message }) => path + ' · ' + message;

export function validate(schema, value, path = '$', partial = false) {
  return inspect(schema, value, path, partial).map(format);
}

function caseErrors(schema, record) {
  const errors = inspect(schema, record, '$', false);
  let previousDate = record?.visit_date;
  let previousNumber = 0;
  const followUps = Array.isArray(record?.follow_ups) ? record.follow_ups : [];
  followUps.forEach((followUp, index) => {
    const path = '$.follow_ups[' + index + ']';
    if (isDate(followUp?.follow_up_date)) {
      if (isDate(previousDate) && followUp.follow_up_date < previousDate) {
        errors.push({ path: path + '.follow_up_date', message: '日期早于就诊或上一次随访，请按时间顺序核对。' });
      }
      previousDate = followUp.follow_up_date;
    }
    if (Number.isInteger(followUp?.follow_up_no)) {
      if (followUp.follow_up_no <= previousNumber) {
        errors.push({ path: path + '.follow_up_no', message: '序号未递增，请按随访顺序填写。' });
      }
      previousNumber = followUp.follow_up_no;
    }
  });
  return errors;
}

export function validateCase(schema, record) {
  return caseErrors(schema, record).map(format);
}

const diagnosisFindings = {
  DENTAL_CARIES: ['caries', '龋病'],
  PERIODONTAL_DISEASE: ['periodontal', '牙周病'],
  FOOD_IMPACTION: ['food_impaction', '食物嵌塞'],
  TOOTH_SENSITIVITY: ['sensitivity', '牙齿敏感'],
  TOOTH_WEAR: ['tooth_wear', '牙齿磨损'],
  TOOTH_LOSS: ['tooth_loss', '牙齿缺失'],
  MALOCCLUSION: ['malocclusion', '牙列不齐'],
};

export function editorIssues(schema, record) {
  const issues = caseErrors(schema, record).map(issue => ({ ...issue, severity: 'error' }));
  const add = (severity, path, message) => issues.push({ severity, path, message });
  const oral = record.oral_exam;
  oral.chief_complaint.forEach((text, index) => {
    if (typeof text === 'string' && !text.trim()) add('error', '$.oral_exam.chief_complaint[' + index + ']',
      '主诉条目为空，请填写患者原话，或确认后移除此空白条目。');
  });
  record.teeth.forEach((tooth, index) => {
    if (tooth.fdi_number === '32' && ['NONE', 'CLASS_I', 'CLASS_II', 'CLASS_III'].includes(tooth.furcation_involvement)) {
      add('warning', '$.teeth[' + index + '].furcation_involvement',
        '32 号牙通常为单根牙。请核实根形，确认无分叉时选“不适用”，尚未检查时选“未检查”。');
    }
  });
  const abnormal = key => record.teeth.some(tooth => tooth.findings?.[key]?.status === 'ABNORMAL');
  for (const code of oral.final_diagnosis) {
    const diagnosis = Object.hasOwn(diagnosisFindings, code) ? diagnosisFindings[code] : undefined;
    if (code === 'NONE' && Object.values(diagnosisFindings).some(([key]) => abnormal(key))) {
      add('warning', '$.oral_exam.final_diagnosis',
        '选择了“无”，但有牙位异常。请核实异常所见与最终诊断是否一致。');
    } else if (diagnosis && !abnormal(diagnosis[0])) {
      add('warning', '$.oral_exam.final_diagnosis',
        '未找到与“' + diagnosis[1] + '”对应的异常牙位记录，请核对客观检查或影像依据，必要时补录。');
    }
  }
  return issues;
}
