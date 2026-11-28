import type { ReactNode } from 'react';

export type Tab = 'loop' | 'tempo' | 'library' | 'setup';

const ICONS: Record<Tab, ReactNode> = {
  loop: (
    <>
      <path d="M17 2l4 4-4 4" />
      <path d="M3 11V9a4 4 0 0 1 4-4h14" />
      <path d="M7 22l-4-4 4-4" />
      <path d="M21 13v2a4 4 0 0 1-4 4H3" />
    </>
  ),
  tempo: (
    <>
      <path d="M9 3h6l4 18H5z" />
      <path d="M12 8l5 6" />
      <path d="M9.5 15h5" />
    </>
  ),
  library: (
    <>
      <path d="M3 7a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z" />
    </>
  ),
  setup: (
    <>
      <path d="M3 6h18M3 12h18M3 18h18" />
      <circle cx="8" cy="6" r="2" />
      <circle cx="16" cy="12" r="2" />
      <circle cx="10" cy="18" r="2" />
    </>
  ),
};

const ITEMS: { id: Tab; label: string }[] = [
  { id: 'loop', label: 'Loop' },
  { id: 'tempo', label: 'Tempo' },
  { id: 'library', label: 'Library' },
  { id: 'setup', label: 'Setup' },
];

export function Nav({ tab, onChange }: { tab: Tab; onChange: (tab: Tab) => void }) {
  return (
    <nav className="nav" aria-label="Sections">
      {ITEMS.map((item) => (
        <button
          key={item.id}
          type="button"
          className={tab === item.id ? 'on' : ''}
          onClick={() => onChange(item.id)}
          aria-current={tab === item.id ? 'page' : undefined}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            {ICONS[item.id]}
          </svg>
          <span>{item.label}</span>
        </button>
      ))}
    </nav>
  );
}
