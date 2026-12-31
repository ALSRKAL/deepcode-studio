import { db } from "../db";
import { runDueJobs } from "./index";

const FIRST_DELAY_MS = 30_000;
const TICK_MS = 5 * 60_000;

export function startJobs(): void {
  // Test runs seed their own data and must not change it from the network.
  if (process.env.CI || process.env.MODEL_CHECK === "off") return;
  let busy = false;
  const tick = async () => {
    if (busy) return;
    busy = true;
    try {
      await runDueJobs(db().db);
    } catch (error) {
      console.warn(`[jobs] ${error instanceof Error ? error.message : "error"}`);
    } finally {
      busy = false;
    }
  };
  setTimeout(() => void tick(), FIRST_DELAY_MS).unref();
  setInterval(() => void tick(), TICK_MS).unref();
}
