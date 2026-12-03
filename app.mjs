import { blank, button, field, fieldLabel, node, objectFields, surfaceLabel } from './fields.mjs';
import { CaseRepository } from './repository.mjs';
import { editorIssues } from './validation.mjs';
import { newCase } from './migration.mjs';

const view = document.querySelector('#view');
const status = document.querySelector('#status');
const imageName = 'MOCK_IMG_HANDOFF.png';
const imagePath = './assets/' + imageName;
const invalidCaseMessage = '病例未保存。请修正待修正问题后再次保存。';
let repo;
let schema;
let samples;
let current;
let persisted;
let baseline;
const hasChanges = () => current != null && JSON.stringify(current) !== baseline;
let busy = false;
let busyWriting = false;

const today = () => new Date(Date.now() - new Date().getTimezoneOffset() * 60000).toISOString().slice(0, 10);
const data = async (url, type) => {
  const response = await fetch(url);
  if (!response.ok) throw new Error('无法读取 ' + url + '（HTTP ' + response.status + '）');
  const mime = response.headers.get('content-type')?.split(';')[0].trim();
  if (mime !== type) throw new Error('资源类型异常 · ' + url + ' · ' + (mime || '无 Content-Type'));
  return response;
};
function message(text, error = false) {
  status.textContent = text;
  status.classList.toggle('error', error);
}
function run(action) {
  return async () => {
    if (busy) return;
    busy = true;
    try { await action(); }
    catch (error) { message(error.message, true); }
    finally { busy = false; }
  };
}
function leave() {
  return !busyWriting && (!hasChanges() || confirm('当前病例有未保存内容。继续离开？可取消并保存草稿。'));
}
window.addEventListener('beforeunload', event => {
  if (hasChanges() || busyWriting) {
    event.preventDefault();
    event.returnValue = true;
  }
});
function download(name, contents) {
  const url = URL.createObjectURL(new Blob([contents], { type: 'application/json' }));
  const anchor = node('a');
  anchor.href = url;
  anchor.download = name;
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30000);
}
function section(title) {
  const panel = node('section');
  panel.append(node('h2', title));
  return panel;
}
function collapsible(panel) {
  const details = node('details', undefined, 'exam-module');
  details.open = true;
  const summary = node('summary');
  summary.append(panel.firstElementChild);
  details.append(summary, ...panel.childNodes);
  panel.append(details);
  return panel;
}
const nextCaseNo = date => repo.nextCaseNo(date, samples.map(record => record.case_no));

async function fresh(patient) {
  if (!leave()) return;
  const date = today();
  openCase(newCase(await nextCaseNo(date), date, patient));
}

function showView(name, target) {
  for (const control of document.querySelectorAll('nav button[aria-current]')) {
    control.removeAttribute('aria-current');
  }
  document.querySelector('#' + name)?.setAttribute('aria-current', 'page');
  target.tabIndex = -1;
  target.focus({ preventScroll: true });
  window.scrollTo(0, 0);
}

async function showList() {
  if (!leave()) return;
  try {
    await list(true);
    message('');
  } catch (error) {
    message('病例列表读取失败。请重试「病例列表」。' + error.message, true);
    status.scrollIntoView({ block: 'start' });
  }
}

async function list(moveFocus = false) {
  const [records, savedDrafts] = await Promise.all([repo.list(), repo.listDrafts()]);
  const panel = section('已保存病例');
  const search = node('label', undefined, 'field');
  const id = node('input');
  id.placeholder = 'OHAI-YYYYMMDD-NNN';
  search.append(node('span', '按病例编号查找'), id);
  const lookup = node('form', undefined, 'actions');
  const find = node('button', '打开病例');
  lookup.append(search, find);
  lookup.onsubmit = event => {
    event.preventDefault();
    run(async () => {
      const record = await repo.get(id.value.trim());
      if (!record) throw new Error('未找到对应病例');
      openCase(record, record);
    })();
  };
  panel.append(lookup);
  if (!records.length) panel.append(node('p', '当前浏览器暂无已保存病例。'));
  for (const record of records) {
    const group = node('div', undefined, 'panel');
    const complaints = record.oral_exam?.chief_complaint;
    const summary = Array.isArray(complaints) ? complaints.filter(value => typeof value === 'string').join('、') : '';
    group.append(node('p', record.case_no + ' · ' + (summary || '未记录主诉')));
    const actions = node('div', undefined, 'actions');
    actions.append(
      button('编辑 ' + record.case_no, run(async () => {
        const latest = await repo.get(record.case_no);
        if (!latest) throw new Error('病例已被删除，请刷新列表');
        openCase(latest, latest);
      })),
      button('为该患者新建就诊', run(() => fresh(record))),
      button('导出此病例', run(async () => download(record.case_no + '.json', await repo.exportJSON(record.case_no)))),
      button('删除此病例', run(async () => {
        if (!confirm('删除模拟病例 ' + record.case_no + '？')) return;
        await repo.remove(record.case_no);
        await list();
        message('已删除 ' + record.case_no);
      })),
    );
    group.append(actions);
    panel.append(group);
  }
  const drafts = section('本机草稿');
  for (const draft of savedDrafts) {
    const row = node('div', undefined, 'actions');
    row.append(button('继续草稿 ' + draft.record.case_no, () =>
      openCase(draft.record, draft.original, draft.key)),
    button('删除草稿 ' + draft.record.case_no, run(async () => {
      if (!confirm('删除此草稿？')) return;
      await repo.removeDraft(draft.key);
      await list();
    })));
    drafts.append(row);
  }
  const imports = section('导入虚构 V1.2 JSON');
  const file = node('input');
  file.type = 'file';
  file.accept = '.json,application/json';
  const label = node('label', '选择仅含虚构病例的 JSON 文件');
  label.append(file);
  file.onchange = run(async () => {
    const selected = file.files[0];
    file.value = '';
    if (!selected || !confirm('确认此文件只包含虚构病例及合成影像？')) return;
    if (selected.size > 10 * 1024 * 1024) throw new Error('导入文件须小于或等于 10 MB');
    const input = JSON.parse(await selected.text());
    await repo.importCases(input);
    await list();
    message('模拟病例导入完成');
  });
  imports.append(label);

  const demo = section('交接包模拟病例');
  const demos = node('div', undefined, 'actions');
  demo.append(button('显示 10 例模拟病例', run(async () => {
    demos.replaceChildren(...samples.map(record => button(record.case_no, run(async () => {
      const existing = await repo.get(record.case_no);
      if (existing && existing.encounter_id !== record.encounter_id) {
        throw new Error('此编号已用于另一病例，请先导出该病例，再选择其他模拟病例');
      }
      openCase(existing ?? record, existing);
    }))));
  })), demos);

  view.replaceChildren(panel, drafts, imports, demo);
  current = persisted = null;
  baseline = undefined;
  if (moveFocus) showView('list', panel.querySelector('h2'));
  else document.querySelector('#list').setAttribute('aria-current', 'page');
}

function toothChart(record, rule) {
  const panel = section('FDI 恒牙牙位图');
  panel.dataset.module = 'teeth';
  panel.append(node('p', '深色为当前牙位，浅青为已录入牙位。红色为待修正，黄色为待核实。'));
  const map = node('div');
  const editor = node('div');
  let selected;
  const select = fdi => {
    selected = fdi;
    renderEditor();
    for (const tile of map.querySelectorAll('[data-fdi]')) {
      tile.setAttribute('aria-pressed', String(tile.dataset.fdi === fdi));
    }
  };
  const renderMap = () => {
    map.replaceChildren();
    for (const [arch, quadrants] of [['上颌', [[1, '右上'], [2, '左上']]], ['下颌', [[4, '右下'], [3, '左下']]]]) {
      map.append(node('h3', arch));
      const row = node('div', undefined, 'arch');
      for (const [number, label] of quadrants) {
        const column = node('div');
        const grid = node('div', undefined, 'quadrant');
        const positions = number === 1 || number === 4 ? [8,7,6,5,4,3,2,1] : [1,2,3,4,5,6,7,8];
        for (const position of positions) {
          const fdi = String(number * 10 + position);
          const tile = button(fdi, () => select(fdi), 'tooth' + (record.teeth.some(tooth => tooth.fdi_number === fdi) ? ' recorded' : ''));
          tile.dataset.fdi = fdi;
          tile.setAttribute('aria-pressed', String(selected === fdi));
          grid.append(tile);
        }
        column.append(node('small', label), grid);
        row.append(column);
      }
      map.append(row);
    }
  };
  const renderEditor = () => {
    editor.replaceChildren();
    if (!selected) return;
    const tooth = record.teeth.find(item => item.fdi_number === selected);
    editor.dataset.path = 'teeth.' + selected;
    editor.append(node('h3', '牙位 ' + selected));
    if (!tooth) {
      editor.append(button('开始记录牙位 ' + selected, () => {
        record.teeth.push({ ...blank(rule), fdi_number: selected });
        renderMap();
        renderEditor();
        editor.querySelector('select')?.focus();
      }));
      return;
    }
    const toothFields = objectFields(rule, tooth, { path: 'teeth.' + selected, omit: ['fdi_number','surfaces'] });
    editor.append(toothFields);
    const canArchive = () => [
      ['caries', tooth.tooth_status === 'MISSING' && tooth.findings.caries, tooth.findings],
      ['pulp_exam', ['MISSING', 'IMPLANT'].includes(tooth.tooth_status) && tooth.pulp_exam, tooth],
    ].filter(([, record]) => record);
    const archive = button('将原龋病或牙髓记录移至历史病史', () => {
      const entries = canArchive();
      if (entries.some(([name]) => tooth.history?.[name])) {
        message('已有同类历史记录。请先核对，并用历史病史备注保留旧内容。', true);
        return;
      }
      if (!entries.length || !confirm('将原记录移入历史病史，保留原值？')) return;
      const history = tooth.history ??= {};
      for (const [name, record, container] of entries) {
        history[name] = record;
        delete container[name];
      }
      renderEditor();
      editor.querySelector('select')?.focus();
    });
    archive.hidden = !canArchive().length;
    toothFields.addEventListener('change', () => { archive.hidden = !canArchive().length; });
    editor.append(archive);
    const surface = rule.properties.surfaces.items;
    const schemaCodes = surface.properties.surface_code.enum;
    const validCodes = schemaCodes.filter(code => /[1-3]$/.test(selected) ? code !== 'O' : code !== 'I');
    const surfacePanel = node('fieldset');
    surfacePanel.dataset.path = 'teeth.' + selected + '.surfaces';
    surfacePanel.append(node('legend', '牙面'));
    const actions = node('div', undefined, 'surface-buttons');
    for (const code of validCodes) {
      const existing = tooth.surfaces?.some(item => item.surface_code === code);
      const tile = button((existing ? '查看 ' : '记录 ') + code, () => {
        const items = tooth.surfaces ??= [];
        if (!items.some(item => item.surface_code === code)) {
          items.push({ surface_code: code, surface_status: 'NOT_TESTED', surface_findings: [] });
          renderEditor();
        }
        editor.querySelector('[data-path="teeth.' + selected + '.surfaces.' + code + '.surface_status"]')?.focus();
      });
      tile.setAttribute('aria-label', tile.textContent + ' 牙面');
      actions.append(tile);
    }
    surfacePanel.append(actions);
    for (const [index, item] of (tooth.surfaces ?? []).entries()) {
      const card = node('fieldset');
      card.dataset.path = surfacePanel.dataset.path + '.' + item.surface_code;
      card.dataset.surfaceIndex = index;
      card.append(node('legend', '牙面 ' + item.surface_code),
        objectFields(surface, item, { path: 'teeth.' + selected + '.surfaces.' + item.surface_code, readOnly: ['surface_code'], omit: ['surface_code'] }),
        button('移除此牙面', () => {
          tooth.surfaces = tooth.surfaces.filter(candidate => candidate !== item);
          renderEditor();
          editor.querySelector('.surface-buttons button')?.focus();
        }));
      surfacePanel.append(card);
    }
    editor.append(surfacePanel, button('移除此牙位记录', () => {
      if (!confirm('移除牙位 ' + selected + ' 的全部记录？')) return;
      record.teeth = record.teeth.filter(item => item !== tooth);
      renderMap();
      renderEditor();
      editor.querySelector('button')?.focus();
    }));
  };
  renderMap();
  panel.append(map, editor);
  return { panel, select };
}

function images(oral) {
  const panel = section('模拟影像');
  panel.dataset.path = 'oral_exam.imaging_image_ref';
  const preview = node('div');
  const label = node('label', undefined, 'field');
  const file = node('input');
  file.type = 'file';
  file.accept = 'image/png';
  file.disabled = true;
  label.append(node('span', '选择项目附带的合成影像'), file);
  const draw = () => {
    preview.replaceChildren();
    const ref = oral.imaging_image_ref;
    if (!ref || ref === 'NOT_APPLICABLE') return;
    preview.append(node('p', ref));
    if (ref !== imageName) return;
    const image = node('img');
    image.src = imagePath;
    image.alt = '合成图形测试影像';
    image.width = 160;
    image.height = 100;
    preview.append(image);
  };
  const attach = () => {
    oral.imaging_image_ref = imageName;
    draw();
    message('已关联合成影像，保存病例以保留引用。');
  };
  file.onchange = run(async () => {
    const picked = file.files[0];
    file.value = '';
    if (!picked) return;
    const known = new Uint8Array(await (await data(imagePath, 'image/png')).arrayBuffer());
    if (picked.name !== imageName || picked.type !== 'image/png' || picked.size !== known.length) {
      throw new Error('请选择项目附带的 ' + imageName);
    }
    const bytes = new Uint8Array(await picked.arrayBuffer());
    if (!bytes.every((byte, index) => byte === known[index])) throw new Error('文件内容与项目合成影像不一致');
    attach();
  });
  file.disabled = false;
  panel.append(label, button('关联内置合成影像', attach), button('移除影像引用', () => {
    delete oral.imaging_image_ref;
    draw();
  }), preview);
  draw();
  return panel;
}

const fdiOrder = ['18','17','16','15','14','13','12','11','21','22','23','24','25','26','27','28',
  '48','47','46','45','44','43','42','41','31','32','33','34','35','36','37','38'];

function issueLocation(issue, model) {
  const raw = issue.path.replace(/^\$\.?/, '');
  const toothMatch = /^teeth\[(\d+)\]/.exec(raw);
  const tooth = toothMatch && model.teeth[Number(toothMatch[1])];
  const fdi = tooth?.fdi_number;
  const surfaceMatch = /\.surfaces\[(\d+)\]/.exec(raw);
  const surfaceIndex = surfaceMatch ? Number(surfaceMatch[1]) : undefined;
  const surface = tooth?.surfaces?.[surfaceIndex]?.surface_code;
  let path = fdi ? raw.replace(toothMatch[0], 'teeth.' + fdi) : raw;
  if (surface) path = path.replace(surfaceMatch[0], '.surfaces.' + surface);
  if (surface && path.endsWith('.surface_code')) path = path.slice(0, -'.surface_code'.length);
  const parts = path.split('.');
  const module = parts[0];
  const labels = [];
  if (fdi) {
    labels.push(fdi + ' 号牙');
    parts.splice(0, 2);
  } else if (module === 'oral_exam' || module === 'patient') {
    labels.push(fieldLabel(parts.shift()));
  }
  for (const [index, part] of parts.entries()) {
    const [, key, number] = /^([^[]+)(?:\[(\d+)\])?$/.exec(part) ?? [];
    if (!key) continue;
    if (surface && parts[index - 1] === 'surfaces') labels.push(surfaceLabel(surface));
    else if (parts[index - 1] === 'sites') labels.push(fieldLabel(key) + '位点');
    else labels.push(fieldLabel(key) + (number === undefined ? '' : '第 ' + (Number(number) + 1) + ' 项'));
  }
  const order = ({ patient: 1, oral_exam: path === 'oral_exam.imaging_image_ref' ? 4 : 2, teeth: 3,
    follow_ups: 5 })[module.replace(/\[.*$/, '')] ?? 0;
  let message = issue.message;
  if (tooth?.tooth_status === 'MISSING' && message.startsWith('当前状态不允许')) {
    message = '该牙位已标记为缺失。请核对牙齿状态，确认后再调整当前检查记录。';
  }
  if (surface && raw.endsWith('.surface_code')) {
    message = '此牙面与牙位不符。请核对录入位置，按正确牙面记录。';
  }
  return { ...issue, message, schemaPath: issue.path, path, fdi, surfaceIndex, order,
    label: labels.join(' › ') || '病例资料' };
}

function bindIssues(form, chart, schema, model, list, counts, summary) {
  let previous = '';
  const moduleFor = issue => {
    if (issue.fdi || issue.order === 3) return chart.panel;
    if (issue.order === 0) return form.querySelector('[data-module="base"]');
    const root = issue.path.split(/[.[]/, 1)[0];
    return form.querySelector('[data-path="' + (issue.order === 4 ? issue.path : root) + '"]')?.closest('section');
  };
  const targetFor = issue => {
    const module = moduleFor(issue);
    if (!module) return form;
    const scope = issue.surfaceIndex === undefined ? module :
      module.querySelector('[data-surface-index="' + issue.surfaceIndex + '"]') ?? module;
    let path = issue.path;
    const fields = [...scope.querySelectorAll('[data-path]')];
    if (scope.dataset.path) fields.unshift(scope);
    while (path) {
      const exact = fields.find(field => field.dataset.path === path);
      if (exact) return exact;
      path = path.replace(/(?:\.[^.[]+|\[\d+\])$/, '');
      if (path === issue.path || !/[.[]/.test(path)) break;
    }
    return module;
  };
  const fieldOrder = path => {
    let rule = schema;
    return path.slice(2).split(/[.\[\]]+/).filter(Boolean).map(part => {
      if (rule?.items) {
        rule = rule.items;
        return Number(part);
      }
      const order = Object.keys(rule?.properties ?? {}).indexOf(part);
      rule = rule?.properties?.[part];
      return order;
    });
  };
  const refresh = () => {
    const issues = editorIssues(schema, model).map(issue => issueLocation(issue, model));
    const order = new Map(issues.map(issue => [issue, fieldOrder(issue.schemaPath)]));
    issues.sort((a, b) => {
      const moduleOrder = a.order - b.order || fdiOrder.indexOf(a.fdi) - fdiOrder.indexOf(b.fdi);
      if (moduleOrder) return moduleOrder;
      const left = order.get(a);
      const right = order.get(b);
      for (let i = 0; i < Math.min(left.length, right.length); i++) {
        if (left[i] !== right[i]) return left[i] - right[i];
      }
      return left.length - right.length;
    });
    for (const element of form.querySelectorAll('[data-issue-level]')) {
      delete element.dataset.issueLevel;
      element.removeAttribute('aria-invalid');
      element.removeAttribute('aria-describedby');
    }
    for (const element of form.querySelectorAll('.field-issue')) element.remove();
    const mark = (element, level) => {
      if (element && element.dataset.issueLevel !== 'error') element.dataset.issueLevel = level;
    };
    const grouped = new Map();
    const errors = issues.filter(issue => issue.severity === 'error').length;
    for (const issue of issues) {
      const module = moduleFor(issue);
      mark(module, issue.severity);
      const jump = () => {
        if (issue.fdi) chart.select(issue.fdi);
        refresh();
        const target = targetFor(issue);
        for (let parent = target; parent && parent !== form; parent = parent.parentElement) {
          if (parent.tagName === 'DETAILS') parent.open = true;
        }
        const focus = target.matches('input,select,textarea') ? target :
          target.querySelector('input,select,textarea,button');
        if (focus) focus.focus({ preventScroll: true });
        else {
          target.tabIndex = -1;
          target.focus({ preventScroll: true });
        }
        target.scrollIntoView({ block: 'center', inline: 'nearest' });
      };
      issue.jump = jump;
      const target = targetFor(issue);
      if (issue.fdi && target.dataset.path !== 'teeth.' + issue.fdi &&
          !target.dataset.path?.startsWith('teeth.' + issue.fdi + '.')) continue;
      if (!grouped.has(target)) grouped.set(target, []);
      grouped.get(target).push(issue);
    }
    for (const [index, [target, entries]] of [...grouped].entries()) {
      const error = entries.some(issue => issue.severity === 'error');
      const level = error ? 'error' : 'warning';
      const note = node('p', entries.map(issue => issue.message).join('\n'), 'field-issue');
      note.id = 'clinical-issue-' + index;
      note.dataset.issueLevel = level;
      const control = target.matches('input,select,textarea');
      const box = control ? target.closest('.field') : target;
      mark(box, level);
      mark(target, level);
      target.setAttribute('aria-describedby', note.id);
      if (error) target.setAttribute('aria-invalid', 'true');
      box.append(note);
    }
    for (const tile of chart.panel.querySelectorAll('[data-fdi]')) {
      const toothIssues = issues.filter(issue => issue.fdi === tile.dataset.fdi);
      const toothErrors = toothIssues.filter(issue => issue.severity === 'error').length;
      const warnings = toothIssues.length - toothErrors;
      if (toothIssues.length) mark(tile, toothErrors ? 'error' : 'warning');
      const badge = [toothErrors ? '!' + toothErrors : '', warnings ? '⚠' + warnings : ''].filter(Boolean).join(' ');
      const label = tile.dataset.fdi + ' 号牙' + (badge ? '，' + toothErrors + ' 项待修正，' + warnings + ' 项待核实' : '');
      if (tile.getAttribute('aria-label') !== label) {
        tile.setAttribute('aria-label', label);
        tile.replaceChildren(tile.dataset.fdi);
        if (badge) tile.append(node('span', badge, 'tooth-issue-count'));
      }
    }
    const signature = JSON.stringify(issues);
    if (signature !== previous) {
      previous = signature;
      counts.textContent = '待修正 ' + errors + ' 项 · 待核实 ' + (issues.length - errors) + ' 项';
      list.replaceChildren(...issues.map(issue => {
        const row = node('li');
        row.append(button((issue.severity === 'error' ? '待修正' : '待核实') + ' · ' +
          issue.label + '：' + issue.message, issue.jump, 'issue-link ' + issue.severity));
        return row;
      }));
      if (!issues.length) {
        list.append(node('li', '当前无待修正问题或核实提醒。'));
        summary.open = false;
      }
    }
    return issues;
  };
  return refresh;
}

function openCase(record, original, draftKey = crypto.randomUUID()) {
  current = structuredClone(record);
  persisted = original;
  baseline = JSON.stringify(current);
  const model = current;
  const props = schema.properties;
  const form = node('form');
  form.noValidate = true;
  const editState = node('p', undefined, 'form-state');
  editState.setAttribute('role', 'status');
  const base = section('模拟病例 ' + model.case_no);
  base.append(objectFields(schema, model, {
    omit: ['schema_version','patient','oral_exam','teeth','follow_ups','legacy_v0_1','case_status'],
    readOnly: ['case_no','patient_id','encounter_id'],
  }));
  const caseState = node('p', '病例状态 · ' + model.case_status);
  base.append(caseState);
  const patient = section('患者资料');
  patient.dataset.path = 'patient';
  patient.append(objectFields(props.patient, model.patient, { path: 'patient' }));
  const oral = section('口腔整体检查');
  oral.dataset.path = 'oral_exam';
  oral.append(objectFields(props.oral_exam, model.oral_exam, { path: 'oral_exam', omit: ['imaging_image_ref'] }));
  const followUps = section('纵向随访');
  followUps.append(field('随访', props.follow_ups, () => model.follow_ups, next => { model.follow_ups = next; }, { required: true, path: 'follow_ups' }));
  const chart = toothChart(model, props.teeth.items);
  base.dataset.module = 'base';
  form.append(collapsible(base), collapsible(patient), collapsible(oral), collapsible(chart.panel),
    images(model.oral_exam), collapsible(followUps));
  if (model.legacy_v0_1) {
    const legacy = section('V0.1 原始字段与影像');
    const details = node('details');
    details.append(node('summary', '查看保留的原字段'));
    for (const [key, value] of Object.entries(model.legacy_v0_1.values)) details.append(node('p', key + ' · ' + value));
    details.append(node('p', '保留的历史影像数量 · ' + model.legacy_v0_1.photos.length));
    legacy.append(details, button('导出此病例的 V0.1 原始记录', () =>
      download('ohai-v0.1-' + model.case_no + '.json', JSON.stringify(model.legacy_v0_1, null, 2))));
    form.append(legacy);
  }
  const footer = node('div', undefined, 'save-bar');
  const summary = node('details', undefined, 'issue-summary');
  const count = node('summary');
  const checks = node('ul', undefined, 'form-issues');
  const counts = node('span');
  counts.setAttribute('aria-live', 'polite');
  count.append(counts);
  summary.append(count, checks);
  const controls = node('div', undefined, 'actions');
  const submit = node('button', '保存模拟病例');
  controls.append(submit, button('返回病例列表', run(showList)), button('保存草稿', run(async () => {
    busyWriting = true;
    try {
      const snapshot = await repo.saveDraft(model, persisted, draftKey);
      baseline = JSON.stringify(snapshot);
      refreshEditState();
      message('草稿已保存至本机');
    } finally {
      busyWriting = false;
    }
  })));
  form.prepend(editState);
  footer.append(summary, controls);
  form.append(footer);
  const refreshIssues = bindIssues(form, chart, schema, model, checks, counts, summary);
  const refreshEditState = () => {
    editState.textContent = hasChanges() ? '有未保存内容' : '无未保存更改';
    const issues = refreshIssues();
    if (status.textContent === invalidCaseMessage && !issues.some(issue => issue.severity === 'error')) message('');
    return issues;
  };
  for (const event of ['input', 'change', 'click']) {
    form.addEventListener(event, () => queueMicrotask(refreshEditState));
  }
  form.onsubmit = event => {
    event.preventDefault();
    run(async () => {
      const first = refreshEditState().find(issue => issue.severity === 'error');
      if (first) {
        message(invalidCaseMessage, true);
        summary.open = true;
        first.jump();
        return;
      }
      busyWriting = true;
      form.inert = true;
      try {
        await repo.save(model, persisted, draftKey);
      } catch (error) {
        if (!persisted && error.name === 'ConstraintError' && !model.legacy_v0_1 && model.case_status === 'DRAFT') {
          const next = await nextCaseNo(model.case_no.slice(5, 9) + '-' + model.case_no.slice(9, 11) + '-' + model.case_no.slice(11, 13));
          const updated = { ...model, case_no: next };
          openCase(updated, undefined, draftKey);
          baseline = null;
            message('另一页面已占用原病例编号。已重新分配 ' + next + '，请核对并保存。', true);
          return;
        }
        throw error;
      } finally {
        form.inert = false;
        busyWriting = false;
      }
      if (model.case_status === 'DRAFT') model.case_status = 'SAVED';
      caseState.textContent = '病例状态 · ' + model.case_status;
      persisted = structuredClone(model);
      baseline = JSON.stringify(model);
      try {
        await list(true);
      } catch (error) {
        refreshEditState();
        message('已保存 ' + model.case_no + '，但病例列表读取失败。请重试「病例列表」。' + error.message, true);
        status.scrollIntoView({ block: 'start' });
        return;
      }
      message('已保存 ' + model.case_no);
    })();
  };
  view.replaceChildren(form);
  showView('new', base.querySelector('h2'));
  refreshEditState();
  message('');
}

try {
  schema = await (await data('./schemas/clinical_data_schema_v1.2.json', 'application/json')).json();
  ({ cases: samples } = await (await data('./fixtures/mock_cases_v1.2.json', 'application/json')).json());
  repo = await CaseRepository.open(schema);
  document.querySelector('#new').onclick = run(() => fresh());
  document.querySelector('#list').onclick = run(showList);
  document.querySelector('#export').onclick = run(async () => {
    if (current) {
      if (!persisted) throw new Error('请先保存病例，再导出 JSON');
      if (hasChanges() && !confirm('导出上次保存的版本？')) return;
      download(persisted.case_no + '.json', await repo.exportJSON(persisted.case_no));
    } else {
      const records = await repo.list();
      const exported = await Promise.all(records.map(record => repo.exportJSON(record.case_no)));
      download('ohai-v0.2-cases.json', JSON.stringify(exported.map(JSON.parse), null, 2));
    }
    message('已生成 JSON 文件');
  });
  document.querySelectorAll('nav button').forEach(button => { button.disabled = false; });
  try {
    await list();
    message('');
  } catch (error) {
    message('病例列表读取失败。请重试「病例列表」。' + error.message, true);
  }
} catch (error) {
  document.querySelectorAll('nav button').forEach(button => { button.disabled = true; });
  message('无法启动病例采集 · ' + error.message, true);
}
if ('serviceWorker' in navigator && window.isSecureContext) {
  const updates = document.querySelector('#update-status');
  navigator.serviceWorker.register('./sw.js', { updateViaCache: 'none' }).then(registration => {
    const indicateWaiting = () => {
      if (!registration.waiting || !navigator.serviceWorker.controller) return;
      updates.textContent = '新版已缓存。请先保存病例或草稿，关闭此应用的所有标签页及已安装窗口，再重新打开。';
      updates.hidden = false;
    };
    const watch = worker => worker?.addEventListener('statechange', indicateWaiting);
    registration.addEventListener('updatefound', () => watch(registration.installing));
    watch(registration.installing);
    indicateWaiting();
    registration.update().catch(error => console.warn('OH-AI update check failed', error));
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden) registration.update().catch(error => console.warn('OH-AI update check failed', error));
    });
  }).catch(error => {
    console.warn('OH-AI offline registration failed', error);
  });
}
