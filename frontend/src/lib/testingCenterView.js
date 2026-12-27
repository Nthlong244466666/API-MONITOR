export const statuses = {
  PENDING: 'Chờ chạy',
  RUNNING: 'Đang chạy',
  PASSED: 'Thành công',
  FAILED: 'Thất bại',
  SKIPPED: 'Bỏ qua',
  CANCELLED: 'Đã hủy',
};
export const stamp = (d) => (d ? new Date(d).toLocaleString('vi-VN') : '—');
export const INITIAL = { name: '', description: '', stopOnFailure: false, steps: [] };
// Bản nháp chỉ giữ trong RAM của tab hiện tại, phân tách theo tài khoản. Không lưu token ra localStorage.
export const workflowDraftMemory = new Map();
