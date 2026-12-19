// Prints what each payout country would be offered. Read-only, sends nothing.
// Usage: node scripts/tremendous-catalog-check.js [DE]
require('dotenv').config({ quiet: true });
const { loadCatalog, optionsFor, PAYOUT_COUNTRIES, DEFAULT_BRANDS } = require('../services/payouts/catalog');

async function main() {
  const catalog = await loadCatalog();
  console.log(`${catalog.sandbox ? 'sandbox' : 'PRODUCTION'}: ${catalog.products.length} products`);
  for (const country of process.argv[2] ? [process.argv[2].toUpperCase()] : PAYOUT_COUNTRIES) {
    const options = optionsFor(catalog, country, { brands: DEFAULT_BRANDS });
    console.log(`\n${country} (${options.length})`);
    for (const o of options) {
      const amounts = o.fixed ? `fixed ${o.fixed.join(', ')}` : `${o.range.min} to ${o.range.max}`;
      console.log(`  ${o.kind.padEnd(8)} ${o.name} [${o.id}] ${o.currency} ${amounts}`);
    }
  }
}

main().catch((err) => {
  console.error('Failed:', err.message);
  process.exit(1);
});
