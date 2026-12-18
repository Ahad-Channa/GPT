// Sandbox check of the Tremendous connection (fake money, delivery LINK so no e-mail is sent).
// Usage: node scripts/tremendous-sandbox-check.js [productId]
// Refuses to run against anything but testflight.
require('dotenv').config({ quiet: true });
const { createTremendousClient } = require('../services/payouts/tremendousClient');

const PAYPAL = 'KV934TZ93NQM';

async function main() {
  const tremendous = createTremendousClient({ env: { ...process.env, TREMENDOUS_ALLOW_LIVE: 'false' } });
  if (!tremendous.sandbox) throw new Error('Sandbox only');
  const externalId = `check-${Date.now()}`;
  const order = { externalId, amountUSD: 5, productId: process.argv[2] || PAYPAL, delivery: 'LINK', recipient: { name: 'Sandbox Check', email: 'sandbox-check@example.com' } };

  const first = await tremendous.createOrder(order);
  console.log('1. new order:', first.httpStatus, first.order.status);
  const second = await tremendous.createOrder(order);
  console.log('2. same id again:', second.httpStatus, second.order.id === first.order.id ? 'same order (no second payment)' : 'DIFFERENT ORDER - PROBLEM');
  try {
    const third = await tremendous.createOrder({ ...order, amountUSD: 6 });
    console.log('3. same id, other amount:', third.httpStatus, third.order.id === first.order.id ? 'same order' : 'DIFFERENT ORDER - PROBLEM');
  } catch (err) {
    console.log('3. same id, other amount: refused', err.status);
  }
  const found = await tremendous.getOrder(externalId);
  console.log('4. lookup by our id:', found?.id === first.order.id ? 'found' : 'NOT FOUND - PROBLEM');
  console.log('5. unknown id:', (await tremendous.getOrder(`${externalId}-none`)) === null ? 'null' : 'PROBLEM');
}

main().catch((err) => {
  console.error('Failed:', err.status || '', err.message);
  process.exit(1);
});
