import { reportAiContext } from './reports.service.js';
import { requestReportDiagnosis } from './reportAiProvider.service.js';

const reasons = {
  AI_NOT_CONFIGURED: 'Gemini chưa được cấu hình. Đang hiển thị phân tích theo quy tắc.',
  AI_RATE_LIMITED: 'Gemini đã đạt giới hạn yêu cầu. Phân tích theo quy tắc vẫn khả dụng.',
  AI_ACCESS_DENIED: 'Không thể truy cập Gemini bằng khóa API hiện tại.',
  AI_MODEL_UNAVAILABLE: 'Model Gemini hiện không khả dụng.',
  AI_PROVIDER_UNAVAILABLE: 'Không thể kết nối Gemini.',
  AI_PROVIDER_ERROR: 'Nhà cung cấp AI đang gặp lỗi.',
  AI_RESPONSE_INVALID: 'AI trả về kết quả không hợp lệ.',
};
export async function generateReportAnalysis(userId, params) {
  const { context, rules, report } = await reportAiContext(userId, params);
  if (!report.summary.runs)
    return {
      source: 'rules',
      model: null,
      reason: 'NO_DATA',
      message: 'Chưa có lượt chạy để phân tích.',
      rules,
      diagnosis: null,
    };
  try {
    const result = await requestReportDiagnosis(context);
    return {
      source: 'gemini',
      model: result.model,
      diagnosis: result.diagnosis,
      rules,
      reason: null,
      message: null,
    };
  } catch (err) {
    // No raw provider error or credentials are returned to the browser.
    const reason = Object.hasOwn(reasons, err?.code) ? err.code : 'AI_PROVIDER_ERROR';
    return { source: 'rules', model: null, reason, message: reasons[reason], diagnosis: null, rules };
  }
}
