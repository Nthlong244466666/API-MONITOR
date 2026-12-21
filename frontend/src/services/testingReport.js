// Export only the server-approved report object. Never use raw Request bodies,
// response previews or headers here.
export function downloadReport(content, name, type) {
  const blob = new Blob([content], { type });
  const href = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = href;
  a.download = name;
  a.click();
  setTimeout(() => URL.revokeObjectURL(href), 5000);
}
function csvCell(value) {
  const text = String(value ?? '');
  // Prefix any spreadsheet formula, including after leading whitespace.
  const safe = /^[=+@\-\t\r]/.test(text.trimStart()) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}
export function csvReport(report) {
  const cols = ['index', 'name', 'method', 'status', 'httpStatus', 'responseTimeMs', 'errorCode'];
  return [cols.map(csvCell).join(','), ...report.steps.map(step => cols.map(key => csvCell(step[key])).join(','))].join('\r\n');
}
