/** A labelled number with − and + buttons, kept within its range. */
export function Stepper(props: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (value: number) => void;
}) {
  const { label, value, min, max, onChange } = props;
  return (
    <div className="widget-stepper">
      <span className="caption">{label}</span>
      <button
        type="button"
        className="icon-btn"
        aria-label={`Fewer: ${label}`}
        disabled={value <= min}
        onClick={() => onChange(value - 1)}
      >
        −
      </button>
      <b className="widget-stepper-value" aria-live="polite">
        {value}
      </b>
      <button
        type="button"
        className="icon-btn"
        aria-label={`More: ${label}`}
        disabled={value >= max}
        onClick={() => onChange(value + 1)}
      >
        +
      </button>
    </div>
  );
}
