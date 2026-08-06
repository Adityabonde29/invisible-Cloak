import type { CompatCheck } from '../hooks/useCompatibility';

export function CompatibilityIssues({ checks }: { checks: CompatCheck[] }) {
  const failing = checks.filter((c) => !c.ok);
  if (failing.length === 0) return null;

  return (
    <div className="compat-panel">
      {failing.map((c) => (
        <div key={c.id} className="compat-row">
          <span className="compat-icon compat-icon--fail">
            <svg viewBox="0 0 20 20" width="14" height="14" fill="none">
              <path d="M5 5l10 10M15 5L5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
            </svg>
          </span>
          <div>
            <p className="compat-label">{c.label}</p>
            {c.detail && <p className="compat-detail">{c.detail}</p>}
          </div>
        </div>
      ))}
    </div>
  );
}
