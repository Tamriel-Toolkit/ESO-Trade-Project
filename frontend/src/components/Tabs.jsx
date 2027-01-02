import { useSlidingMark } from "@/hooks/useSlidingMark";

/** A row of choices with a line under the chosen one. `options` holds [value, text] pairs. */
export default function Tabs({ label, value, options, onChange, className = "rb-order-tabs" }) {
  const ref = useSlidingMark("[aria-pressed=true]", value);
  return <div ref={ref} className={`mark-tabs ${className}`} role="group" aria-label={label}>
    {options.map(([key, text]) => <button key={key} type="button" aria-pressed={value === key} onClick={() => onChange(key)}>{text}</button>)}
  </div>;
}
