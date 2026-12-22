import { db } from "./db";
import { checkForNewModels } from "./newModels";

const FIRST_DELAY_MS = 30_000;
const EVERY_MS = 60 * 60_000;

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
}
