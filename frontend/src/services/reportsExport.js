const download = (blob, name) => {
  const link = document.createElement('a'),
    href = URL.createObjectURL(blob);
  link.href = href;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  setTimeout(() => URL.revokeObjectURL(href), 3000);
};
const csvCell = (value) => {
  const raw = String(value ?? '');
  const safe = /^[=+@\-\t\r]/.test(raw.trimStart()) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
};
const escapeHtml = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  );
export function exportReportJson(view, ai = null) {
  download(
    new Blob(
      [
        JSON.stringify(
          { ...view, aiAnalysis: ai?.diagnosis ? { model: ai.model, diagnosis: ai.diagnosis } : null },
          null,
          2,
        ),
      ],
      { type: 'application/json;charset=utf-8' },
    ),
    `api-monitor-report-${view.range}d.json`,
  );
}
export function exportReportCsv(view, rows = view.recentRuns) {
  const cols = ['Ngày', 'Collection', 'Trạng thái', 'PASS', 'FAIL', 'Bỏ qua', 'Retry', 'Thời gian (ms)'];
  const lines = [cols.map(csvCell).join(',')];
  for (const r of rows)
    lines.push(
      [r.createdAt, r.collectionName, r.status, r.passed, r.failed, r.skipped, r.retryCount, r.durationMs]
        .map(csvCell)
        .join(','),
    );
  download(
    new Blob(['\uFEFF' + lines.join('\r\n')], { type: 'text/csv;charset=utf-8' }),
    `api-monitor-runs-${view.range}d.csv`,
  );
}
export function printReport(view, ai = null) {
  // Print to PDF via the browser's Print / Save as PDF dialogue. No third-party service.
  const frame = document.createElement('iframe');
  frame.setAttribute('title', 'Báo cáo in');
  frame.style.position = 'fixed';
  frame.style.width = '1px';
  frame.style.height = '1px';
  frame.style.opacity = '0';
  frame.style.pointerEvents = 'none';
  document.body.append(frame);
  const rows = view.recentRuns
    .map(
      (r) =>
        `<tr><td>${escapeHtml(new Date(r.createdAt).toLocaleString('vi-VN'))}</td><td>${escapeHtml(r.collectionName)}</td><td>${escapeHtml(r.status)}</td><td>${r.passed}/${r.failed}</td><td>${r.durationMs ?? '—'}</td></tr>`,
    )
    .join('');
  const err = view.errors.map((e) => `<tr><td>${escapeHtml(e.label)}</td><td>${e.count}</td></tr>`).join('');
  const slowest = view.slowest
    .slice(0, 10)
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.name)}</td><td>${r.executions}</td><td>${r.avgMs ?? '—'}</td><td>${r.p95Ms ?? '—'}</td><td>${r.failed}</td></tr>`,
    )
    .join('');
  const flaky = view.flaky
    .slice(0, 10)
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.name)}</td><td>${r.passed}</td><td>${r.failed}</td><td>${r.retries}</td></tr>`,
    )
    .join('');
  const trends = view.trend
    .slice(-14)
    .map(
      (r) =>
        `<tr><td>${escapeHtml(r.date)}</td><td>${r.passed}</td><td>${r.failed}</td><td>${r.passRate ?? '—'}%</td><td>${r.p95LatencyMs ?? '—'} ms</td></tr>`,
    )
    .join('');
  const summary = view.summary;
  const aiHtml = ai?.diagnosis
    ? `<h2>Phân tích bằng AI (giả thuyết)</h2><p>${escapeHtml(ai.diagnosis.summary)}</p><h3>Hướng kiểm tra</h3><ul>${(ai.diagnosis.recommendedActions || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul><h3>Bằng chứng</h3><ul>${(ai.diagnosis.evidence || []).map((x) => `<li>${escapeHtml(x)}</li>`).join('')}</ul><p>Độ tin cậy: ${escapeHtml(ai.diagnosis.confidence)}. Đây là giả thuyết cần được xác nhận.</p>`
    : '';
  const html = `<!doctype html><html lang="vi"><head><meta charset="UTF-8"><title>API Monitor · Báo cáo ${view.range} ngày</title><style>@page{size:A4;margin:17mm}body{font-family:Arial,sans-serif;color:#151823;font-size:11px}h1{font-size:22px}h2{font-size:15px;margin-top:28px}table{border-collapse:collapse;width:100%;margin-top:12px}td,th{border-bottom:1px solid #cbd5e1;padding:7px;text-align:left}th{background:#eee}p{line-height:1.6}.muted{color:#555}.grid{display:flex;gap:20px;flex-wrap:wrap}.metric{border:1px solid #bbb;border-radius:6px;padding:12px;min-width:105px}.metric strong{display:block;font-size:18px;margin-top:5px}</style></head><body><h1>API Monitor · Báo cáo kiểm thử</h1><p class="muted">Khoảng thời gian: ${escapeHtml(view.from)} — ${escapeHtml(view.to)}. Dữ liệu tính từ lịch sử thực tế; mẫu ${view.sample.analyzed}/${view.sample.totalMatching} lượt chạy${view.sample.truncated ? ' (có giới hạn mẫu)' : ''}.</p><div class="grid"><div class="metric">Tổng lượt chạy<strong>${summary.runs}</strong></div><div class="metric">Tỷ lệ PASS<strong>${summary.passRate ?? '—'}%</strong></div><div class="metric">Lượt FAIL<strong>${summary.failed}</strong></div><div class="metric">P95 latency<strong>${summary.p95LatencyMs ?? '—'} ms</strong></div></div><h2>Xu hướng 14 ngày gần nhất</h2><table><tr><th>Ngày</th><th>PASS</th><th>FAIL</th><th>PASS rate</th><th>P95 latency</th></tr>${trends}</table><h2>Phân loại lỗi</h2><table><tr><th>Nhóm lỗi</th><th>Số bước</th></tr>${err || '<tr><td colspan="2">Không có lỗi</td></tr>'}</table><h2>API có độ trễ cao</h2><table><tr><th>Request</th><th>Số bước</th><th>TB (ms)</th><th>P95 (ms)</th><th>FAIL</th></tr>${slowest || '<tr><td colspan="5">Chưa có dữ liệu</td></tr>'}</table><h2>Kiểm thử không ổn định</h2><table><tr><th>Request</th><th>PASS</th><th>FAIL</th><th>Retry</th></tr>${flaky || '<tr><td colspan="4">Chưa ghi nhận</td></tr>'}</table><h2>Lịch sử gần nhất</h2><table><tr><th>Thời gian</th><th>Collection</th><th>Trạng thái</th><th>PASS/FAIL</th><th>ms</th></tr>${rows || '<tr><td colspan="5">Chưa có lượt chạy</td></tr>'}</table>${aiHtml}<p class="muted">Báo cáo không chứa token, URL, header, request body hay response body. Lựa chọn “Lưu dưới dạng PDF” trong hộp thoại in.</p></body></html>`;
  frame.onload = () => {
    try {
      frame.contentWindow?.focus();
      frame.contentWindow?.print();
    } catch {}
    setTimeout(() => frame.remove(), 60000);
  };
  frame.srcdoc = html;
}

// Direct browser PDF exporter. JPEG-backed A4 pages retain Vietnamese glyphs
// via the browser's font renderer, without exposing data to a third party.
// Unlike printReport(), this creates a genuine downloadable .pdf file.
const pdfNum = (n) => (Number.isFinite(n) ? Number(n.toFixed(2)) : 0);
const pdfText = (v) => String(v ?? '—');
const pdfMetric = (v) => (typeof v === 'number' && Number.isFinite(v) ? v.toLocaleString('vi-VN') : '—');
const pdfDate = (v) => {
  try {
    return new Date(v).toLocaleString('vi-VN');
  } catch {
    return '—';
  }
};
const pdfBytes = (text) => new TextEncoder().encode(text);
function jpegFromCanvas(canvas) {
  const data = canvas.toDataURL('image/jpeg', 0.85).split(',')[1];
  if (!data) throw Error('Trình duyệt không tạo được ảnh cho PDF.');
  const binary = atob(data),
    buf = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) buf[i] = binary.charCodeAt(i);
  return buf;
}
function makePdf(pages) {
  const chunks = [];
  let size = 0;
  const offsets = [0];
  const push = (data) => {
    const b = typeof data === 'string' ? pdfBytes(data) : data;
    chunks.push(b);
    size += b.length;
  };
  push('%PDF-1.4\n');
  // 1 catalog; 2 pages; each A4 page uses a JPEG image as its content.
  const obj = (id, content) => {
    offsets[id] = size;
    push(`${id} 0 obj\n${content}\nendobj\n`);
  };
  const count = pages.length;
  obj(1, '<< /Type /Catalog /Pages 2 0 R >>');
  obj(2, `<< /Type /Pages /Count ${count} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(' ')}] >>`);
  for (let i = 0; i < count; i++) {
    const pageId = 3 + i * 3,
      imageId = pageId + 1,
      streamId = pageId + 2;
    const page = pages[i],
      jpeg = jpegFromCanvas(page);
    obj(
      pageId,
      `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595.28 841.89] /Resources << /XObject << /Im1 ${imageId} 0 R >> >> /Contents ${streamId} 0 R >>`,
    );
    offsets[imageId] = size;
    push(
      `${imageId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${page.width} /Height ${page.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`,
    );
    push(jpeg);
    push('\nendstream\nendobj\n');
    const content = 'q\n595.28 0 0 841.89 0 0 cm\n/Im1 Do\nQ\n';
    const stream = pdfBytes(content);
    offsets[streamId] = size;
    push(`${streamId} 0 obj\n<< /Length ${stream.length} >>\nstream\n`);
    push(stream);
    push('endstream\nendobj\n');
  }
  const start = size;
  push(`xref\n0 ${3 + 3 * count}\n0000000000 65535 f \n`);
  for (let i = 1; i < 3 + 3 * count; i++) push(`${String(offsets[i]).padStart(10, '0')} 00000 n \n`);
  push(`trailer\n<< /Size ${3 + 3 * count} /Root 1 0 R >>\nstartxref\n${start}\n%%EOF`);
  return new Blob(chunks, { type: 'application/pdf' });
}
export async function downloadReportPdf(view, ai = null) {
  if (!view?.summary) throw Error('Chưa có dữ liệu báo cáo để xuất PDF.');
  // 1240x1754 = approximately 150 dpi A4; cap pages to avoid memory pressure.
  const W = 1240,
    H = 1754,
    PAD = 76,
    RIGHT = W - PAD,
    contentW = W - 2 * PAD;
  const pages = [];
  let canvas,
    ctx,
    y = 0;
  const bg = '#ffffff',
    ink = '#1a1b29',
    muted = '#535a6d',
    line = '#d9dfeb',
    brand = '#6d28d9';
  function startPage() {
    if (pages.length >= 30) throw Error('Báo cáo quá dài để xuất trực tiếp. Hãy thu hẹp khoảng thời gian.');
    canvas = document.createElement('canvas');
    canvas.width = W;
    canvas.height = H;
    ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw Error('Trình duyệt không hỗ trợ Canvas.');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.textBaseline = 'top';
    ctx.fillStyle = brand;
    ctx.fillRect(PAD, 55, 9, 42);
    ctx.font = 'bold 25px Arial, sans-serif';
    ctx.fillStyle = ink;
    ctx.fillText('API MONITOR', PAD + 22, 64);
    ctx.font = '19px Arial, sans-serif';
    ctx.fillStyle = muted;
    ctx.textAlign = 'right';
    ctx.fillText('ADVANCED REPORTS', RIGHT, 67);
    ctx.textAlign = 'left';
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(PAD, 110);
    ctx.lineTo(RIGHT, 110);
    ctx.stroke();
    y = 135;
    pages.push(canvas);
  }
  const newPageIf = (height) => {
    if (y + height > H - 135) startPage();
  };
  function wrap(text, maxWidth, font) {
    ctx.font = font;
    const lines = [];
    for (const paragraph of pdfText(text).split('\n')) {
      const words = paragraph.split(/\s+/);
      let row = '';
      for (let word of words) {
        if (!word) continue;
        const candidate = row ? row + ' ' + word : word;
        if (ctx.measureText(candidate).width <= maxWidth) {
          row = candidate;
          continue;
        }
        if (row) {
          lines.push(row);
          row = '';
        }
        // Long identifiers must wrap rather than overflow beyond the printable page.
        while (ctx.measureText(word).width > maxWidth && word.length > 1) {
          let n = 1;
          while (n < word.length && ctx.measureText(word.slice(0, n + 1)).width <= maxWidth) n++;
          lines.push(word.slice(0, n));
          word = word.slice(n);
        }
        row = word;
      }
      if (row) lines.push(row);
      if (!paragraph.trim()) lines.push('');
    }
    return lines;
  }
  function write(
    text,
    {
      x = PAD,
      width = contentW,
      font = '23px Arial, sans-serif',
      color = ink,
      lineHeight = 33,
      space = 10,
      maxLines = 0,
    } = {},
  ) {
    let lines = wrap(text, width, font);
    if (maxLines > 0 && lines.length > maxLines)
      lines = lines.slice(0, maxLines - 1).concat(lines[maxLines - 1] + '…');
    for (const value of lines) {
      newPageIf(lineHeight);
      ctx.font = font;
      ctx.fillStyle = color;
      ctx.fillText(value, x, y);
      y += lineHeight;
    }
    y += space;
  }
  function heading(text) {
    newPageIf(75);
    y += 14;
    write(text, { font: 'bold 31px Arial, sans-serif', color: ink, lineHeight: 39, space: 13 });
  }
  function rule() {
    newPageIf(26);
    ctx.strokeStyle = line;
    ctx.beginPath();
    ctx.moveTo(PAD, y + 6);
    ctx.lineTo(RIGHT, y + 6);
    ctx.stroke();
    y += 24;
  }
  function table(headers, rows, ratios) {
    const widths = ratios.map((r) => r * contentW),
      headH = 44,
      lh = 30;
    const drawRow = (cells, isHeader) => {
      const font = isHeader ? 'bold 19px Arial, sans-serif' : '19px Arial, sans-serif';
      const lines = cells.map((cell, i) => wrap(pdfText(cell), widths[i] - 24, font));
      const rowH = Math.max(44, ...lines.map((a) => a.length * lh + 15));
      if (y + rowH > H - 135) {
        startPage();
        if (!isHeader) drawRow(headers, true);
      }
      ctx.fillStyle = isHeader ? '#eee9fa' : '#ffffff';
      ctx.fillRect(PAD, y, contentW, rowH);
      let x = PAD;
      cells.forEach((_, i) => {
        ctx.font = font;
        ctx.fillStyle = ink;
        for (let j = 0; j < lines[i].length; j++) ctx.fillText(lines[i][j], x + 10, y + 12 + j * lh);
        x += widths[i];
      });
      ctx.strokeStyle = line;
      ctx.beginPath();
      ctx.moveTo(PAD, y + rowH);
      ctx.lineTo(RIGHT, y + rowH);
      ctx.stroke();
      y += rowH;
    };
    drawRow(headers, true);
    if (!rows.length) drawRow(['Chưa có dữ liệu', ...headers.slice(1).map(() => '')], false);
    else for (const row of rows) drawRow(row, false);
    y += 15;
  }
  startPage();
  heading('Báo cáo kiểm thử API');
  write(`Khoảng thời gian: ${pdfDate(view.from)} – ${pdfDate(view.to)}`, {
    font: '21px Arial, sans-serif',
    color: muted,
  });
  write(
    `Dữ liệu: ${pdfMetric(view.sample?.analyzed)} / ${pdfMetric(view.sample?.totalMatching)} lượt chạy${view.sample?.truncated ? ' (giới hạn mẫu)' : ''}.`,
    { font: '21px Arial, sans-serif', color: muted },
  );
  heading('Tổng quan');
  const s = view.summary;
  table(
    ['Chỉ số', 'Giá trị'],
    [
      ['Lượt chạy', pdfMetric(s.runs)],
      ['Tỷ lệ PASS', s.passRate == null ? '—' : `${pdfMetric(s.passRate)}%`],
      ['Lượt FAILED', pdfMetric(s.failed)],
      ['Latency trung bình', `${pdfMetric(s.avgLatencyMs)} ms`],
      ['Latency P95', `${pdfMetric(s.p95LatencyMs)} ms`],
      ['Lần retry', pdfMetric(s.retries)],
    ],
    [0.64, 0.36],
  );
  heading('Xu hướng 14 ngày gần nhất');
  table(
    ['Ngày', 'PASS', 'FAIL', 'PASS rate', 'P95 (ms)'],
    (view.trend || [])
      .slice(-14)
      .map((t) => [
        t.date,
        t.passed,
        t.failed,
        t.passRate == null ? '—' : `${pdfMetric(t.passRate)}%`,
        pdfMetric(t.p95LatencyMs),
      ]),
    [0.22, 0.15, 0.15, 0.23, 0.25],
  );
  heading('Phân loại lỗi');
  table(
    ['Nhóm lỗi', 'Số bước'],
    (view.errors || []).map((e) => [e.label, e.count]),
    [0.74, 0.26],
  );
  heading('API có độ trễ cao');
  table(
    ['Request', 'Lượt', 'TB (ms)', 'P95 (ms)', 'FAIL'],
    (view.slowest || [])
      .slice(0, 10)
      .map((r) => [r.name, r.executions, pdfMetric(r.avgMs), pdfMetric(r.p95Ms), r.failed]),
    [0.4, 0.13, 0.17, 0.18, 0.12],
  );
  heading('Kiểm thử không ổn định');
  table(
    ['Request', 'PASS', 'FAIL', 'Retry'],
    (view.flaky || []).slice(0, 10).map((r) => [r.name, r.passed, r.failed, r.retries]),
    [0.52, 0.16, 0.16, 0.16],
  );
  heading('Nhận định tự động');
  if (view.insights?.length)
    for (const insight of view.insights) {
      write(insight.title, { font: 'bold 23px Arial, sans-serif', space: 5 });
      write(insight.description, { color: muted });
      rule();
    }
  else write('Không có nhận định trong khoảng thời gian đã chọn.', { color: muted });
  heading('Lịch sử chạy gần nhất');
  table(
    ['Thời gian', 'Collection', 'Trạng thái', 'PASS', 'FAIL'],
    (view.recentRuns || [])
      .slice(0, 25)
      .map((r) => [pdfDate(r.createdAt), r.collectionName, r.status, r.passed, r.failed]),
    [0.23, 0.34, 0.21, 0.11, 0.11],
  );
  if (ai?.diagnosis) {
    heading('Phân tích AI – Giả thuyết');
    write(ai.diagnosis.summary);
    for (const [label, items] of [
      ['Nguyên nhân có thể', ai.diagnosis.possibleCauses],
      ['Hướng kiểm tra và cải thiện', ai.diagnosis.recommendedActions],
      ['Bằng chứng', ai.diagnosis.evidence],
      ['Giới hạn', ai.diagnosis.limitations],
    ]) {
      heading(label);
      for (const item of items || []) write('• ' + item, { color: muted });
    }
    write(`Mô hình: ${ai.model || '—'} · Độ tin cậy: ${ai.diagnosis.confidence || '—'}`, { color: muted });
  }
  rule();
  write('Báo cáo tạo từ lịch sử chạy. Phân tích AI chỉ là giả thuyết, cần kiểm chứng.', {
    font: '18px Arial, sans-serif',
    color: muted,
  });
  // Write a page number in the footer. No user secrets are added to the export.
  for (let i = 0; i < pages.length; i++) {
    const footer = pages[i].getContext('2d');
    footer.fillStyle = muted;
    footer.font = '18px Arial, sans-serif';
    footer.textAlign = 'right';
    footer.fillText(`Trang ${i + 1}/${pages.length}`, RIGHT, H - 76);
  }
  const pdf = makePdf(pages);
  download(pdf, `api-monitor-report-${view.range}d-${new Date().toISOString().slice(0, 10)}.pdf`);
}
