/** Runs once when the web server starts: the hourly model check, with or without an admin visiting. */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { watchModels } = await import("./lib/modelWatch");
    watchModels();
  }
}
