export function upgrade11(original, patientId) {
  const record = structuredClone(original);
  record.schema_version = '1.2';
  // A pseudonym is not a reliable identity across records. Share an ID only after explicit confirmation.
  record.patient_id = patientId ?? 'P-' + record.case_no;
  record.encounter_id = 'E-' + record.case_no;
  const saliva = record.patient.saliva;
  const channel = { UNSTIMULATED_WHOLE: 'unstimulated', STIMULATED_WHOLE: 'stimulated' }[
    saliva?.saliva_collection_method
  ];
  if (channel) {
    const { xerostomia, saliva_collection_method, ...measurements } = saliva;
    record.patient.saliva = { [channel]: measurements };
    if (xerostomia !== undefined) record.patient.saliva.xerostomia = xerostomia;
  }
  if (record.oral_exam.imaging_image_ref === 'MOCK_IMG.jpg') {
    record.oral_exam.imaging_image_ref = 'MOCK_IMG_HANDOFF.png';
  }
  for (const tooth of record.teeth) {
    // V1.1 findings at missing positions are legacy observations, not a current natural-tooth exam.
    if (tooth.tooth_status === 'MISSING' && tooth.findings.caries) {
      tooth.history = { caries: tooth.findings.caries };
      delete tooth.findings.caries;
    }
    const wear = tooth.findings.tooth_wear;
    if (wear?.type) {
      if (wear.type === 'WEDGE') wear.manifestations = ['WEDGE'];
      else if (wear.type !== 'NOT_APPLICABLE') {
        wear.mechanism_hypotheses = [{ mechanism: wear.type, basis: 'V1.1 原磨损类型，依据待核实' }];
      }
      delete wear.type;
    }
    for (const surface of tooth.surfaces ?? []) {
      if (surface.surface_finding !== undefined) {
        surface.surface_findings = ['NONE', 'NOT_TESTED'].includes(surface.surface_finding)
          ? [] : [surface.surface_finding];
        delete surface.surface_finding;
      }
    }
  }
  return record;
}

export function newCase(caseNo, date, patient) {
  return {
    schema_version: '1.2',
    case_no: caseNo,
    visit_date: date,
    case_status: 'DRAFT',
    patient_id: patient?.patient_id ?? 'P-' + crypto.randomUUID(),
    encounter_id: 'E-' + crypto.randomUUID(),
    patient: patient ? {
      patient_pseudonym: patient.patient.patient_pseudonym,
      age_group: patient.patient.age_group,
      sex: patient.patient.sex,
    } : { patient_pseudonym: 'PATIENT_' + caseNo.slice(-3), age_group: 'UNKNOWN', sex: 'UNKNOWN' },
    oral_exam: { chief_complaint: [], objective_findings: '', etiology_hypothesis: [], final_diagnosis: [] },
    teeth: [],
    follow_ups: [],
  };
}

export function upgrade01(original, caseNo, date) {
  const record = newCase(caseNo, date);
  const values = original.values;
  record.patient_id = 'P-' + record.encounter_id.slice(2);
  record.legacy_v0_1 = structuredClone(original);
  if (values['主诉']) record.oral_exam.chief_complaint = [String(values['主诉'])];
  if (['男', '女'].includes(values['性别'])) record.patient.sex = values['性别'] === '男' ? 'M' : 'F';
  const age = values['年龄'] === '' || values['年龄'] == null ? NaN : Number(values['年龄']);
  if (Number.isInteger(age) && age >= 0 && age <= 130) {
    const lower = Math.floor(age / 10) * 10;
    record.patient.age_group = age >= 80 ? '80_PLUS' : lower + '_' + (lower + 9);
  }
  return record;
}
