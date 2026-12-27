import { useEffect } from 'react';

export default function PageHeader({ title, description }) {
  useEffect(() => {
    document.title = `${title} · API Monitor`;
  }, [title]);

  return (
    <header className="mb-6">
      <p className="text-xs font-medium text-muted" aria-label="Vị trí hiện tại">
        API Monitor / {title}
      </p>
      <h1 className="mt-2 text-3xl font-bold tracking-tight text-ink">{title}</h1>
      {description && <p className="mt-2 text-sm text-muted">{description}</p>}
    </header>
  );
}
