export interface Product {
  name: string;
  /** The share of people who click it when they see it. The shop does not know this. */
  appeal: number;
  /** What the shop knows: how often it was shown, and clicked. */
  views: number;
  clicks: number;
}

export interface Shop {
  products: Product[];
  days: number;
  /** Clicks since the first day, over all products. */
  clicks: number;
}

export const VISITORS = 1000;

/** A shop before its first day, with a few views of each product. The tent was unlucky in its first 40. */
export const newShop = (): Shop => ({
  products: [
    { name: "Rain jacket", appeal: 0.04, views: 100, clicks: 5 },
    { name: "Backpack", appeal: 0.06, views: 100, clicks: 6 },
    { name: "Tent", appeal: 0.09, views: 40, clicks: 1 },
    { name: "Lamp", appeal: 0.03, views: 100, clicks: 4 },
    { name: "Boots", appeal: 0.05, views: 60, clicks: 2 },
  ],
  days: 0,
  clicks: 0,
});

/** The product clicked most per view so far. */
export const favorite = ({ products }: Shop): Product =>
  products.reduce((a, b) => (b.clicks / b.views > a.clicks / a.views ? b : a));

/**
 * One day of visitors, each shown one product: the favorite, except for `share` of them, who see every product
 * equally often. Clicks are the average expected, without luck, so that days can be compared.
 */
export function day(shop: Shop, share: number): Shop {
  const best = favorite(shop);
  let clicks = 0;
  const products = shop.products.map((product) => {
    const tried = (VISITORS * share) / shop.products.length;
    const views = tried + (product === best ? VISITORS * (1 - share) : 0);
    clicks += views * product.appeal;
    return { ...product, views: product.views + views, clicks: product.clicks + views * product.appeal };
  });
  return { products, days: shop.days + 1, clicks: shop.clicks + clicks };
}
