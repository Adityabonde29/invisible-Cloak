import { CheckIcon } from './icons';

interface Step {
  label: string;
  state: 'pending' | 'active' | 'done';
}

export function Stepper({ steps }: { steps: Step[] }) {
  return (
    <div className="stepper">
      {steps.map((s, i) => (
        <div className={`step step-${s.state}`} key={s.label}>
          <div className="step-marker">
            {s.state === 'done' ? <CheckIcon /> : <span>{i + 1}</span>}
          </div>
          <span className="step-label">{s.label}</span>
          {i < steps.length - 1 && <div className="step-line" />}
        </div>
      ))}
    </div>
  );
}
