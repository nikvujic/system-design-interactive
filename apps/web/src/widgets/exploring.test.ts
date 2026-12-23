import { describe, expect, it } from "vitest";
import { day, favorite, newShop, type Shop } from "./exploring";

const afterDays = (days: number, share: number) => {
  let shop: Shop = newShop();
  for (let i = 0; i < days; i++) shop = day(shop, share);
  return shop;
};

describe("a shop that recommends what was clicked most", () => {
  it("starts with a wrong idea of the best product, from too few views", () => {
    const shop = newShop();
    const best = shop.products.reduce((a, b) => (b.appeal > a.appeal ? b : a));
    expect(best.name).toBe("Tent");
    // One click in 40 views looks like 2.5%, though 9% of people would click it.
    expect(best.clicks / best.views).toBe(0.025);
    expect(favorite(shop).name).toBe("Backpack");
  });

  it("never finds out when it only shows its favorite", () => {
    const shop = afterDays(20, 0);
    expect(favorite(shop).name).toBe("Backpack");
    // 1,000 visitors a day, of whom 6% click: 60 clicks on each of 20 days.
    expect(shop.clicks).toBeCloseTo(1200);
    expect(shop.products.find((product) => product.name === "Tent")!.views).toBe(40);
  });

  it("finds the best product after three days with a tenth of the views for trying others", () => {
    // The tent gets 20 views a day. (1 + 1.8 x 2) / 80 is 5.75%, still below the backpack's 6%;
    // (1 + 1.8 x 3) / 100 is 6.4%.
    expect(favorite(afterDays(2, 0.1)).name).toBe("Backpack");
    expect(favorite(afterDays(3, 0.1)).name).toBe("Tent");
  });

  it("earns most over time by trying a little: neither never nor half the time", () => {
    // By hand: 900 views x 6% + 100 views x 5.4% on average is 59.4 clicks a day for 3 days,
    // then 900 x 9% + 5.4 = 86.4 a day for 17.
    expect(afterDays(20, 0.1).clicks).toBeCloseTo(3 * 59.4 + 17 * 86.4);
    // Half the views: 30 + 27 = 57 clicks the first day, then 45 + 27 = 72 a day.
    expect(afterDays(20, 0.5).clicks).toBeCloseTo(57 + 19 * 72);
  });
});
