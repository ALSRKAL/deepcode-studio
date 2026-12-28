import { db } from "./db";
import { refreshRates } from "./exchangeRates";
import { checkForNewModels } from "./newModels";

const FIRST_DELAY_MS = 30_000;
const EVERY_MS = 60 * 60_000;
/** Both rate sources change once a day at most. */
const RATES_EVERY_MS = 12 * 60 * 60_000;

export function watchModels(): void {
  // Test runs seed their own catalog and must not change it from the network.
  if (process.env.CI || process.env.MODEL_CHECK === "off") return;
  const tick = () => {
    void checkForNewModels(db().db, { force: true }).catch((error: unknown) => {
      console.warn(`[models] hourly check failed: ${error instanceof Error ? error.message : "error"}`);
    });
  };
  setTimeout(tick, FIRST_DELAY_MS).unref();
  setInterval(tick, EVERY_MS).unref();
  const rates = () => {
    void refreshRates(db().db).catch((error: unknown) => {
      console.warn(`[prices] exchange rate check failed: ${error instanceof Error ? error.message : "error"}`);
    });
  };
  setTimeout(rates, FIRST_DELAY_MS).unref();
  setInterval(rates, RATES_EVERY_MS).unref();
}
