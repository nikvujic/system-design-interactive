import { useState } from "react";
import { day, favorite, newShop, VISITORS } from "./exploring";

const SHARES = [0, 0.1, 0.5];
const percent = (share: number) => `${(share * 100).toFixed(1)}%`;

/**
 * A shop that shows each visitor one product, normally the one clicked most so far. The learner picks how many
 * visitors see something else, lets days pass, and sees whether the shop finds its best product.
 */
export function ExploringWidget() {
  const [share, setShare] = useState(0);
  const [shop, setShop] = useState(newShop);
  const shown = favorite(shop);
  const best = shop.products.reduce((a, b) => (b.appeal > a.appeal ? b : a));
  const pass = (days: number) => {
    let next = shop;
    for (let i = 0; i < days; i++) next = day(next, share);
    setShop(next);
  };
  return (
    <div className="widget">
      <div className="geo-places">
        <span className="caption">Visitors who see any product</span>
        {SHARES.map((value) => (
          <button
            key={value}
            type="button"
            className="btn"
            aria-pressed={share === value}
            onClick={() => {
              setShare(value);
              setShop(newShop());
            }}
          >
            {value * 100}%
          </button>
        ))}
      </div>
      <div className="figure-table">
        <table>
          <thead>
            <tr>
              <th>Product</th>
              <th>Shown</th>
              <th>Clicked so far</th>
              <th>Would click</th>
            </tr>
          </thead>
          <tbody>
            {shop.products.map((product) => (
              <tr key={product.name}>
                <td>
                  {product === shown ? <b>{product.name}</b> : product.name}
                  {product === shown && <span className="faint"> favorite</span>}
                </td>
                <td className="mono">{Math.round(product.views).toLocaleString("en-US")}</td>
                <td className="mono">{percent(product.clicks / product.views)}</td>
                <td className="mono faint">{percent(product.appeal)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="widget-buttons">
        <button type="button" className="btn" onClick={() => pass(1)}>
          A day passes
        </button>
        <button type="button" className="btn" onClick={() => pass(20 - shop.days)} disabled={shop.days >= 20}>
          Go to day 20
        </button>
        <button type="button" className="btn btn-ghost" onClick={() => setShop(newShop())}>
          Start over
        </button>
      </div>
      <p className={`widget-verdict ${shown === best ? "ok" : "bad"}`} role="status">
        Day {shop.days}: {Math.round(shop.clicks).toLocaleString("en-US")} clicks so far.{" "}
        {shown === best
          ? `The shop has found that people like the ${best.name.toLowerCase()} most.`
          : `The shop takes the ${shown.name.toLowerCase()} for its best product, and it is not.`}
      </p>
      <p className="hint">
        {VISITORS.toLocaleString("en-US")} visitors a day see one product each. The last column is what the
        shop cannot see.
      </p>
    </div>
  );
}
