// A small, entirely fictional catalogue for running and teaching offline.
export function sample(asOf: string) {
  const securities = ["Grove", "Banyan", "River", "Orchard", "Valley", "Meadow"];
  const specs = [
    { name: "Sample Flexi Cap Fund", category: "Flexi Cap", weights: [30, 15, 20, 5, 10, 5] },
    { name: "Sample Small Cap Fund", category: "Small Cap", weights: [7, 3, 5, 7, 34, 38] },
    { name: "Sample Large Cap Fund", category: "Large Cap", weights: [39, 42, 8, 2, 0, 1] },
  ];
  const funds = specs.map(({ name, category, weights: [a, b, c, d, e, f] }, i) => ({
    id: "sample-" + i, name, amc: "Sample Mutual Fund", category, asOf,
    status: "verified", source: null, aliases: [], large: a + b,
    mid: c + d, small: e + f, other: 100 - a - b - c - d - e - f, international: 0,
  }));
  const stocks = specs.map(({ name, weights }, i) => {
    const holdings = weights.map((weight, j) => ({
      isin: "XX000000000" + j, name: "Sample " + securities[j], weight,
    })).filter(h => h.weight !== 0);
    return {
      id: funds[i].id, name, asOf, holdings, status: "verified-listed-equity",
      weightCovered: 100 - funds[i].other, holdingCount: holdings.length,
    };
  });
  return [{ funds }, { asOf, funds: stocks }];
}
