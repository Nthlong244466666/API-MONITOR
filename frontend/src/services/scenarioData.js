// API_MONITOR_V45_DATA_FILE_PARSER. All data validated again on backend.
export function parseScenarioCsv(content) {
  const input = String(content).replace(/^\uFEFF/, '');
  if (input.length > 32000) throw Error('File CSV quá lớn.');
  const rows = [];
  let row = [],
    v = '',
    quoted = false;
  for (let i = 0; i < input.length; i++) {
    const c = input[i];
    if (quoted) {
      if (c === '"' && input[i + 1] === '"') {
        v += '"';
        i++;
      } else if (c === '"') quoted = false;
      else v += c;
    } else if (c === '"') {
      if (v !== '') throw Error('CSV không hợp lệ.');
      quoted = true;
    } else if (c === ',') {
      row.push(v);
      v = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && input[i + 1] === '\n') i++;
      row.push(v);
      v = '';
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
    } else v += c;
  }
  if (quoted) throw Error('CSV chưa đóng dấu nháy.');
  if (v !== '' || row.length) {
    row.push(v);
    rows.push(row);
  }
  if (!rows.length) return [];
  const header = rows.shift();
  if (header.some((x) => !x) || new Set(header).size !== header.length)
    throw Error('Header CSV không hợp lệ.');
  if (rows.some((x) => x.length !== header.length)) throw Error('Số cột CSV không khớp.');
  return rows.map((x) => Object.fromEntries(header.map((name, i) => [name, x[i]])));
}
export function parseScenarioRows(text) {
  if (!text.trim()) return [];
  let rows;
  try {
    rows = JSON.parse(text);
  } catch {
    throw Error('Data-Driven cần mảng JSON hợp lệ.');
  }
  if (!Array.isArray(rows)) throw Error('Dữ liệu phải là một mảng JSON.');
  return rows;
}
