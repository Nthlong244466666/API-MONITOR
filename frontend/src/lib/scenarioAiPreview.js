// AI suggestions are inert editor data until the user explicitly applies and saves them.
export const phaseText = Object.freeze({
  SETUP: 'Chuẩn bị (Setup)',
  TEST: 'Kiểm thử (Test)',
  TEARDOWN: 'Dọn dẹp (Teardown)',
});
const phases = new Set(Object.keys(phaseText));

export function normalizeAiPreview(result, projectId, scenarioId = '') {
  const entries = result?.steps;
  if (!Array.isArray(entries) || entries.length < 1 || entries.length > 15)
    throw Error('AI không trả về danh sách 1–15 bước hợp lệ.');
  const steps = entries.map((item, i) => {
    if (typeof item?.requestId !== 'string' || !item.requestId || !phases.has(item.phase))
      throw Error(`Bước gợi ý ${i + 1} không hợp lệ.`);
    return {
      requestId: item.requestId,
      phase: item.phase,
      requestName: typeof item.requestName === 'string' ? item.requestName.slice(0, 120) : '',
      method: typeof item.method === 'string' ? item.method.slice(0, 12) : '',
    };
  });
  return { projectId, scenarioId, steps };
}

export function applyAiPreview(current, preview, selectedIndices, mode = 'append') {
  if (
    !Array.isArray(current) ||
    !Array.isArray(preview) ||
    !Array.isArray(selectedIndices) ||
    !['append', 'replace'].includes(mode)
  )
    throw Error('Thông tin áp dụng đề xuất không hợp lệ.');
  const selected = new Set(selectedIndices);
  if ([...selected].some((i) => !Number.isInteger(i) || i < 0 || i >= preview.length))
    throw Error('Lựa chọn bước AI không hợp lệ.');
  if (!selected.size) throw Error('Hãy chọn ít nhất một bước AI.');
  const picked = preview
    .filter((_, i) => selected.has(i))
    .map((item, i) => ({
      key: `ai-${Date.now()}-${i}-${Math.random().toString(36).slice(2)}`,
      requestId: item.requestId,
      phase: item.phase,
      urlTemplate: '',
      extractRules: [],
      workflowPolicy: null,
    }));
  if ((mode === 'append' ? current.length : 0) + picked.length > 30)
    throw Error('Scenario tối đa 30 bước. Hãy bỏ chọn bớt bước.');
  if (mode === 'replace') return picked;
  // Keep phases in runnable order when adding to a well-ordered existing Scenario.
  // Do not shuffle user-authored steps within the same phase.
  const rank = { SETUP: 0, TEST: 1, TEARDOWN: 2 };
  const merged = [...current];
  for (const step of picked) {
    const pos = merged.findIndex((s) => rank[s.phase] > rank[step.phase]);
    if (pos < 0) merged.push(step);
    else merged.splice(pos, 0, step);
  }
  return merged;
}
