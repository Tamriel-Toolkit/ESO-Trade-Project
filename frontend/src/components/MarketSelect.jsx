export function MarketSelect({ label, value, options, empty, onChange, disabled }) {
  const entries = Array.isArray(options) ? options.map(value => (Array.isArray(value) ? value : [value, value])) : Object.entries(options);
  if (value && !entries.some(([key]) => key === value)) entries.push([value, value]);
  return <label className="market-field"><span>{label}</span><select value={value} disabled={disabled} onChange={event => onChange(event.target.value)}>
    {empty && <option value="">{empty}</option>}{entries.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
  </select></label>;
}
