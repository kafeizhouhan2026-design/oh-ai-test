import { blank, button, field, node, objectFields } from './fields.mjs';
import { CaseRepository } from './repository.mjs';
import { validate, validateCase } from './validation.mjs';
import { newCase } from './migration.mjs';

const view = document.querySelector('#view');
const status = document.querySelector('#status');
const imageName = 'MOCK_IMG_HANDOFF.png';
const imagePath = './assets/' + imageName;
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
const nextCaseNo = date => repo.nextCaseNo(date, samples.map(record => record.case_no));

async function fresh(patient) {
  if (!leave()) return;
  const date = today();
  openCase(newCase(await nextCaseNo(date), date, patient));
}

async function list() {
  const records = await repo.list();
  current = persisted = null;
  baseline = undefined;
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
    group.append(node('p', record.case_no + ' · ' + (record.oral_exam.chief_complaint.join('、') || '未记录主诉')));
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
  for (const draft of await repo.listDrafts()) {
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
}

function toothChart(record, rule) {
  const panel = section('FDI 恒牙牙位图');
  panel.append(node('p', '面对患者排列。深色为当前牙位，浅青为已录入牙位。'));
  const map = node('div');
  const editor = node('div');
  let selected;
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
          const tile = button(fdi, () => {
            selected = fdi;
            renderMap();
            renderEditor();
            map.querySelector('[data-fdi="' + fdi + '"]').focus();
          }, 'tooth' + (record.teeth.some(tooth => tooth.fdi_number === fdi) ? ' recorded' : ''));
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
    for (const item of tooth.surfaces ?? []) {
      const card = node('fieldset');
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
  return panel;
}

function images(oral) {
  const panel = section('模拟影像');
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
  const checks = node('p', undefined, 'form-issues');
  checks.setAttribute('aria-live', 'polite');
  const refreshEditState = () => {
    editState.textContent = hasChanges() ? '有未保存内容' : '无未保存更改';
    const errors = validate(schema, model, '$', true);
    checks.textContent = errors.join('\n');
  };
  for (const event of ['input', 'change', 'click']) {
    form.addEventListener(event, () => queueMicrotask(refreshEditState));
  }
  const base = section('模拟病例 ' + model.case_no);
  base.append(objectFields(schema, model, {
    omit: ['schema_version','patient','oral_exam','teeth','follow_ups','legacy_v0_1','case_status'],
    readOnly: ['case_no','patient_id','encounter_id'],
  }), node('p', '病例状态 · ' + model.case_status));
  const patient = section('患者资料');
  patient.append(objectFields(props.patient, model.patient, { path: 'patient' }));
  const oral = section('口腔整体检查');
  oral.append(objectFields(props.oral_exam, model.oral_exam, { path: 'oral_exam', omit: ['imaging_image_ref'] }));
  const followUps = section('纵向随访');
  followUps.append(field('随访', props.follow_ups, () => model.follow_ups, next => { model.follow_ups = next; }, { required: true, path: 'follow_ups' }));
  form.append(base, patient, oral, toothChart(model, props.teeth.items), images(model.oral_exam), followUps);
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
  const controls = node('div', undefined, 'actions');
  const submit = node('button', '保存模拟病例');
  controls.append(submit, button('保存草稿', run(async () => {
    busyWriting = true;
    try {
      const snapshot = await repo.saveDraft(model, original, draftKey);
      baseline = JSON.stringify(snapshot);
      refreshEditState();
      message('草稿已保存至本机');
    } finally {
      busyWriting = false;
    }
  })));
  form.prepend(editState, checks);
  form.append(controls);
  form.onsubmit = event => {
    event.preventDefault();
    run(async () => {
      const errors = validateCase(schema, model);
      if (errors.length) throw new Error(errors.join('\n'));
      busyWriting = true;
      form.inert = true;
      try {
        await repo.save(model, original, draftKey);
      } catch (error) {
        if (!original && error.name === 'ConstraintError' && !model.legacy_v0_1 && model.case_status === 'DRAFT') {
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
      baseline = JSON.stringify(model);
      await list();
      message('已保存 ' + model.case_no);
    })();
  };
  view.replaceChildren(form);
  refreshEditState();
  message('');
}

try {
  schema = await (await data('./schemas/clinical_data_schema_v1.2.json', 'application/json')).json();
  ({ cases: samples } = await (await data('./fixtures/mock_cases_v1.2.json', 'application/json')).json());
  repo = await CaseRepository.open(schema);
  document.querySelector('#new').onclick = run(() => fresh());
  document.querySelector('#list').onclick = run(async () => {
    if (leave()) { await list(); message(''); }
  });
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
  await list();
  document.querySelectorAll('nav button').forEach(button => { button.disabled = false; });
  message('');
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
