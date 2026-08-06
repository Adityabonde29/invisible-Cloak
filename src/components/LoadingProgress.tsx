interface Props {
  label: string;
  percent: number;
  elapsedSec: number;
  compact?: boolean;
}

export function LoadingProgress({ label, percent, elapsedSec, compact }: Props) {
  const slow = elapsedSec >= 10 && percent < 100;
  return (
    <div className={`progress-wrap ${compact ? 'compact' : ''}`}>
      <div className="progress-track">
        <div className="progress-fill" style={{ width: `${percent}%` }} />
      </div>
      <p className="progress-label">
        {label}
        {percent < 100 && <span className="progress-time"> · {elapsedSec}s</span>}
      </p>
      {slow && !compact && (
        <p className="progress-hint">
          Still working — first load fetches AI models and can take a while on slower connections.
        </p>
      )}
    </div>
  );
}
