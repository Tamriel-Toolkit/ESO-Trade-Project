/**
 * Where each price for sale sits against the usual range. The numbers are in the text beside it.
 * `pointed` is the price of the listing someone points at in the table below.
 * Prices over twice the usual range are only counted, or the rest would be squeezed together.
 */
export function PriceScale({ low, typical, high, prices, label, pointed }) {
  const shown = prices.filter(price => price > 0 && price <= high * 2).sort((a, b) => a - b);
  const above = prices.filter(price => price > high * 2).length;
  const [from, to] = [Math.min(low, ...shown), Math.max(high, ...shown)];
  if (!prices.length || !(from < to)) return null;
  const at = price => `${((price - from) / (to - from)) * 100}%`;
  return <div className="price-scale">
    <div className="price-track" aria-hidden="true">
      <span className="price-usual" style={{ left: at(low), width: `calc(${at(high)} - ${at(low)})` }} />
      <span className="price-typical" style={{ left: at(typical) }} />
      {shown.map((price, index) => <i key={index} className={price === pointed ? "is-pointed" : undefined} style={{ left: at(price), "--order": Math.min(index, 12) }} />).reverse()}
    </div>
    <p aria-hidden="true"><span><i />{label}</span><span><span className="price-usual" />Usual range</span><span><span className="price-typical" />Typical</span></p>
    {above > 0 && <small>{above === 1 ? "1 listing costs" : `${above} listings cost`} too much to fit here.</small>}
  </div>;
}
