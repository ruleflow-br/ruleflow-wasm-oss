// The models are checked in as synthetic JSON fixtures, not generated results.
export const PRESETS = [
  {
    id: "order",
    title: "Order routing",
    file: "order-routing.json",
    description: "A fictional shipping policy. Choose a route, calculate a fee, and set handling days.",
    scenarios: [
      { name: "Expedited parcel", description: "A small expedited order matches R2.", inputs: { order_total: 85, weight_kg: 1.2, expedited: true } },
      { name: "Standard · free shipping", description: "A standard order above the synthetic fee threshold.", inputs: { order_total: 120, weight_kg: 2, expedited: false } },
      { name: "Heavy freight", description: "The first rule takes precedence over expedited shipping.", inputs: { order_total: 150, weight_kg: 20, expedited: true } },
      { name: "Standard · paid shipping", description: "A standard order below the synthetic fee threshold.", inputs: { order_total: 70, weight_kg: 2, expedited: false } }
    ]
  },
  {
    id: "loan",
    title: "Loan eligibility (synthetic fixture)",
    file: "loan-eligibility.json",
    description: "Historical engine test fixture only. Invented values and rules; never use it for actual lending decisions.",
    scenarios: [
      { name: "Synthetic prime case", description: "The documented native/WASM parity fixture.", inputs: { credit_score: 780, income: 80000, age: 40 } },
      { name: "Synthetic medium case", description: "A sample case exercising the switch fallback.", inputs: { credit_score: 700, income: 40000, age: 19 } },
      { name: "Synthetic fallback case", description: "A sample case exercising the last decision-table rule.", inputs: { credit_score: 500, income: 10000, age: 35 } }
    ]
  }
];
