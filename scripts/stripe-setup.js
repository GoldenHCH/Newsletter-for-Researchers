import dotenv from "dotenv";
import { fileURLToPath, pathToFileURL } from "node:url";
import path from "node:path";
import { LOOKUP_KEYS, PRICES, PRODUCT_NAME, priceText } from "../src/billing.js";
import { SUBSCRIPTION_PLANS } from "../src/plan.js";

// Makes or finds the Stripe product and prices Afterword sells
// (src/billing.js, docs/build/billing.md):
//   one product, "Afterword Plus" (metadata afterword=plus), and three USD
//   prices on it, found by lookup_key: afterword_plus_monthly ($12 a month),
//   afterword_plus_quarterly ($36 every 3 months), afterword_plus_annual
//   ($100 a year).
//   npm run stripe:setup            with a test-mode (sandbox) key
//   npm run stripe:setup -- --live  with a live key
// Safe to run again: what already matches is left alone. A price with the
// right lookup_key but the wrong amount or interval can't be edited (Stripe
// prices are fixed), so a new one is made and the lookup_key moved to it;
// the old price keeps any subscriptions already on it.
// Needs STRIPE_SECRET_KEY, a key that can write products and prices (the
// site's own restricted key only needs to read them). A live key is refused
// without --live, so a sandbox run can't touch real money by mistake.

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PRODUCT_TAG = { afterword: "plus" };

// "test" for sk_test_/rk_test_ keys, "live" for sk_live_/rk_live_, else null.
export function keyMode(key) {
  const match = /^(sk|rk)_(test|live)_/.exec(String(key ?? "").trim());
  return match ? match[2] : null;
}

const matches = (price, want) =>
  price.unit_amount === want.amount &&
  price.currency === want.currency &&
  price.recurring?.interval === want.interval &&
  (price.recurring?.interval_count ?? 1) === want.intervalCount;

// stripe: a Stripe client (or a fake with the same methods). log: one line
// per thing found or made. → { product, prices: { plan: { id, action } } }
// with action "found", "created" or "replaced".
export async function setupPrices(stripe, { log = console.log } = {}) {
  const keys = SUBSCRIPTION_PLANS.map((plan) => LOOKUP_KEYS[plan]);
  const { data: existing } = await stripe.prices.list({ lookup_keys: keys, expand: ["data.product"], limit: keys.length });
  const byKey = new Map(existing.map((price) => [price.lookup_key, price]));

  // The product: the one our prices are on, else one tagged afterword=plus,
  // else a new one.
  let product = existing.map((price) => price.product).find((p) => p && typeof p === "object" && !p.deleted) ?? null;
  if (!product) {
    const { data: products } = await stripe.products.list({ limit: 100 });
    product = products.find((p) => p.metadata?.afterword === PRODUCT_TAG.afterword) ?? null;
  }
  if (product) {
    log(`[stripe-setup] product found: ${product.name} (${product.id})`);
  } else {
    product = await stripe.products.create({ name: PRODUCT_NAME, metadata: PRODUCT_TAG });
    log(`[stripe-setup] product created: ${product.name} (${product.id})`);
  }

  const prices = {};
  for (const plan of SUBSCRIPTION_PLANS) {
    const key = LOOKUP_KEYS[plan];
    const want = PRICES[plan];
    const found = byKey.get(key);
    if (found && found.active && matches(found, want)) {
      prices[plan] = { id: found.id, action: "found" };
      log(`[stripe-setup] ${key}: found ${found.id} (${priceText(plan)})`);
      continue;
    }
    const created = await stripe.prices.create({
      product: product.id,
      currency: want.currency,
      unit_amount: want.amount,
      recurring: { interval: want.interval, interval_count: want.intervalCount },
      lookup_key: key,
      transfer_lookup_key: Boolean(found),
      nickname: `${PRODUCT_NAME}, ${plan}`,
    });
    prices[plan] = { id: created.id, action: found ? "replaced" : "created" };
    log(`[stripe-setup] ${key}: ${found ? `replaced ${found.id} with` : "created"} ${created.id} (${priceText(plan)})`);
  }
  return { product: { id: product.id, name: product.name }, prices };
}

async function main() {
  dotenv.config({ path: path.join(ROOT, ".env") });
  dotenv.config({ path: path.join(ROOT, ".env.local") });
  const key = process.env.STRIPE_SECRET_KEY?.trim();
  if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
  const mode = keyMode(key);
  if (!mode) throw new Error("STRIPE_SECRET_KEY doesn't look like a Stripe secret or restricted key");
  const live = process.argv.includes("--live");
  if (mode === "live" && !live) throw new Error("that is a live-mode key: run npm run stripe:setup -- --live to change the live account");
  if (mode === "test" && live) throw new Error("--live was given with a test-mode key");
  console.log(`[stripe-setup] ${mode} mode`);
  const { default: Stripe } = await import("stripe");
  await setupPrices(new Stripe(key));
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main().catch((err) => {
    console.error("[stripe-setup] Fatal:", err.message);
    process.exit(1);
  });
}
