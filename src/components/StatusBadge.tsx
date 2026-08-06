interface Props {
  label: string;
  active: boolean;
  done?: boolean;
}

export function StatusBadge({ label, active, done }: Props) {
  return (
    <div className={`status-badge ${active ? 'active' : ''} ${done ? 'done' : ''}`}>
      <span className="status-dot" />
      {label}
    </div>
  );
}
