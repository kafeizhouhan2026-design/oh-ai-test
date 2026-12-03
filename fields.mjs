const labels = {
  case_no: '病例编号', patient_id: '患者编号', encounter_id: '就诊编号', visit_date: '就诊日期',
  case_status: '病例状态', patient_pseudonym: '患者化名', age_group: '年龄组', sex: '性别',
  systemic: '全身健康', diet: '饮食与行为', saliva: '唾液功能', xerostomia: '口干',
  chief_complaint: '主诉（患者原话）', objective_findings: '客观检查',
  etiology_hypothesis: '医生病因假设', final_diagnosis: '最终诊断', hypothesis: '假设', basis: '依据',
  caries: '龋病', periodontal: '牙周病', food_impaction: '食物嵌塞', sensitivity: '牙齿敏感',
  tooth_wear: '牙齿磨损', tooth_loss: '牙齿缺失', malocclusion: '牙齿排列不齐',
  fdi_number: 'FDI 牙位', tooth_status: '牙齿状态', tooth_mobility: '松动度', furcation_involvement: '根分叉病变',
  surface_code: '牙面', surface_status: '牙面检查状态', status: '检查状态',
  probing_depth: '探诊深度（mm）', attachment_loss: '临床附着丧失（mm）', bleeding_on_probing: '探诊出血',
  saliva_flow_rate: '唾液流率（mL/min）', saliva_ph: '唾液 pH', buffering_capacity: '缓冲能力',
  follow_up_no: '随访序号', follow_up_date: '随访日期', follow_up_note: '随访备注',
  cold_response: '冷测反应', electric_response: '电测反应', percussion: '叩诊', palpation: '触诊',
  mechanism: '机制', notes: '备注', space: '邻接间隙', severity: '程度', type: '类型',
  imaging_type: '影像类型', imaging_findings: '影像所见', periodontal_bone_loss: '牙槽骨吸收', periapical_lesion: '根尖病变',
  sugar_intake_frequency: '糖摄入频率', acidic_drink_frequency: '酸性饮料频率',
  patient: '患者资料', oral_exam: '口腔整体检查', teeth: '牙位', findings: '单牙检查',
  sites: '牙周六位点', surfaces: '牙面', surface_findings: '牙面表现', pulp_exam: '牙髓及根尖检查',
  history: '历史病史', follow_ups: '随访', imaging_image_ref: '模拟影像引用',
  systemic_disease_history: '全身疾病史', diabetes_status: '糖尿病', hypertension: '高血压',
  autoimmune_disease: '自身免疫性疾病', medication_history: '用药史', allergy_history: '过敏史',
  smoking_status: '吸烟情况', alcohol_use: '饮酒情况', reflux_frequency: '反流症状频率',
  brushing_frequency: '刷牙频率', brushing_method: '刷牙方式', flossing: '使用牙线',
  acidic_food_frequency: '酸性食物频率', between_meal_sugar_frequency: '餐间糖暴露频率',
  saliva_collection_method: '唾液采集方式', unstimulated: '非刺激性全唾液', stimulated: '刺激性全唾液',
  occlusal_relationship: '咬合关系', occlusal_contact_count: '咬合接触点数', premature_contact: '早接触',
  occlusal_interference: '咬合干扰', masticatory_function: '咀嚼功能', tmj_symptoms: '颞下颌关节症状',
  interproximal_food_impaction: '邻接间隙食物嵌塞', trigger: '诱发因素', degree: '程度',
  manifestations: '磨损形态', mechanism_hypotheses: '磨损机制假设', reason: '缺失原因',
  prosthesis: '修复体', angle_class: '安氏分类', crowding: '拥挤程度',
  follow_up_interval: '随访间隔', follow_up_outcome: '随访结果', symptom_change: '症状变化',
  patient_compliance: '患者依从性',
  MB: '近中颊', B: '颊', DB: '远中颊', ML: '近中舌', L: '舌', DL: '远中舌',
};
const choices = {
  NORMAL: '正常', ABNORMAL: '异常', NOT_TESTED: '未检查', UNKNOWN: '未知', NOT_APPLICABLE: '不适用',
  PRESENT: '存在', MISSING: '缺失', IMPLANT: '种植体',
  DENTAL_CARIES: '龋病', PERIODONTAL_DISEASE: '牙周病', FOOD_IMPACTION: '食物嵌塞',
  TOOTH_SENSITIVITY: '牙齿敏感', TOOTH_WEAR: '牙齿磨损', TOOTH_LOSS: '牙齿缺失',
  MALOCCLUSION: '牙列不齐', NONE: '无', SAVED: '已保存', DRAFT: '草稿',
  O: '咬合面', M: '近中面', D: '远中面', B: '颊面', L: '舌面', I: '切缘',
};

export const fieldLabel = (key, rule) => rule?.title ?? labels[key] ?? key;
export const surfaceLabel = code => choices[code] ?? code;

export function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}
export function button(text, action, className = 'secondary') {
  const element = node('button', text, className);
  element.type = 'button';
  element.addEventListener('click', action);
  return element;
}
export function blank(schema, key) {
  if (schema.type === 'object') {
    return Object.fromEntries((schema.required ?? []).flatMap(name => {
      const value = blank(schema.properties[name], name);
      return value === undefined ? [] : [[name, value]];
    }));
  }
  if (schema.type === 'array') return [];
  if (schema.enum?.includes('NOT_TESTED') && ['status', 'surface_status', 'tooth_status'].includes(key)) return 'NOT_TESTED';
  return undefined;
}

export function field(key, schema, get, set, { required = false, readOnly = false, path = key } = {}) {
  const title = fieldLabel(key, schema);
  if (schema.type === 'object' || schema.type === 'array') {
    const box = node('fieldset', undefined, 'field wide');
    box.dataset.path = path;
    box.append(node('legend', title));
    const body = node('div');
    box.append(body);
    const draw = () => {
      body.replaceChildren();
      const value = get();
      if (schema.type === 'object') {
        if (!required) {
          const toggle = node('label', undefined, 'toggle');
          const input = node('input');
          input.type = 'checkbox';
          input.checked = value !== undefined;
          input.onchange = () => {
            if (input.checked || !Object.keys(value ?? {}).length || confirm('清除此项记录？')) {
              set(input.checked ? blank(schema, key) : undefined);
              draw();
              body.querySelector('input').focus();
            } else input.checked = true;
          };
          toggle.append(input, node('span', '记录' + title));
          body.append(toggle);
        }
        if (value !== undefined) body.append(objectFields(schema, value, { path }));
        return;
      }
      if (schema.items.enum) {
        const grid = node('div', undefined, 'grid');
        for (const choice of schema.items.enum) {
          const label = node('label', undefined, 'toggle');
          const check = node('input');
          check.type = 'checkbox';
          check.checked = (get() ?? []).includes(choice);
          check.onchange = () => {
            const values = (get() ?? []).filter(item => item !== choice);
            if (check.checked) values.push(choice);
            set(values);
          };
          label.append(check, node('span', choices[choice] ? choices[choice] + ' · ' + choice : choice));
          grid.append(label);
        }
        body.append(grid);
        return;
      }
      (value ?? []).forEach((item, index) => {
        const row = node('div', undefined, 'array-row');
        if (schema.items.type === 'object') row.dataset.path = path + '[' + index + ']';
        const name = title + ' ' + (index + 1);
        row.append(schema.items.type === 'object'
          ? objectFields(schema.items, item, { path: path + '[' + index + ']' })
          : field(name, schema.items, () => get()[index], updated => {
            get()[index] = updated ?? '';
          }, { required: true, path: path + '[' + index + ']' }));
        const actions = node('div', undefined, 'actions');
        actions.append(button('移除 ' + name, () => {
          set(get().filter((_, i) => i !== index));
          draw();
          body.lastElementChild.focus();
        }));
        row.append(actions);
        body.append(row);
      });
      body.append(button('添加' + title, () => {
        const value = blank(schema.items, key) ?? '';
        if (key === 'follow_ups') value.follow_up_no = (get()?.at(-1)?.follow_up_no ?? 0) + 1;
        set([...(get() ?? []), value]);
        draw();
        body.lastElementChild.previousElementSibling?.querySelector('input,select,textarea')?.focus();
      }));
    };
    draw();
    return box;
  }
  const wrap = node('label', undefined, 'field');
  wrap.append(node('span', title));
  const types = [schema.type].flat();
  const select = schema.enum !== undefined;
  const multiline = ['objective_findings', 'imaging_findings', 'follow_up_note', 'notes', 'basis'].includes(key);
  const input = node(select ? 'select' : multiline ? 'textarea' : 'input');
  input.dataset.path = path;
  if (select) {
    input.append(new Option(required ? '请选择' : '未记录', ''));
    for (const choice of schema.enum) {
      const caption = key === 'sex' ? ({ M: '男', F: '女', UNKNOWN: '未知' })[choice] : choices[choice];
      input.append(new Option(caption ?? choice, choice));
    }
  } else if (!multiline) {
    input.type = schema.format === 'date' ? 'date' : types.some(type => ['number','integer'].includes(type)) ? 'number' : 'text';
    if (input.type === 'number') {
      input.step = types.includes('integer') ? '1' : 'any';
      if (schema.minimum !== undefined) input.min = schema.minimum;
      if (schema.maximum !== undefined) input.max = schema.maximum;
    }
  }
  input.value = get() ?? '';
  input.readOnly = readOnly;
  const state = () => { input.dataset.state = input.value; };
  state();
  input.addEventListener('input', () => {
    const value = input.type === 'number' ? (input.value === '' ? undefined : input.valueAsNumber)
      : input.value === '' && (!required || select) ? undefined : input.value;
    set(value);
    state();
  });
  wrap.append(input);
  return wrap;
}

export function objectFields(schema, value, { path = '', omit = [], readOnly = [] } = {}) {
  const grid = node('div', undefined, 'grid');
  for (const [key, rule] of Object.entries(schema.properties)) {
    if (omit.includes(key)) continue;
    grid.append(field(key, rule, () => value[key], next => {
      if (next === undefined) delete value[key];
      else value[key] = next;
    }, { required: schema.required?.includes(key), readOnly: readOnly.includes(key), path: path ? path + '.' + key : key }));
  }
  return grid;
}
