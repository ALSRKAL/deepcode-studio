/** Runs once when the web server starts: the jobs that need no admin visit (docs/plan/08). */
export async function register(): Promise<void> {
  if (process.env.NEXT_RUNTIME === "nodejs") {
    const { startJobs } = await import("./lib/automation/start");
    startJobs();
  }
}
