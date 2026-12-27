export default function IncidentStatusBadge({ status }) {
  const isOpen = status === 'OPEN';
  const label = status === 'OPEN' ? 'Đang diễn ra' : status === 'RESOLVED' ? 'Đã xử lý' : 'Không xác định';
  return (
    <span
      className={`inline-flex items-center rounded-full border px-2.5 py-1 text-xs font-semibold ${isOpen ? 'border-down/30 bg-down/10 text-down' : 'border-up/30 bg-up/10 text-up'}`}
    >
      {label}
    </span>
  );
}
