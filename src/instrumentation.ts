type TickerStore = typeof globalThis & {
  __marketingAiTicker?: ReturnType<typeof setInterval>;
};

export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs") return;
  const store = globalThis as TickerStore;
  if (store.__marketingAiTicker) return;

  const timer = setInterval(() => {
    void (async () => {
      try {
        const { processDueEnrollments } = await import("./lib/server/engine");
        await processDueEnrollments(25);
        const { processDueSocialPosts } = await import("./lib/server/social");
        await processDueSocialPosts(10);
        const { runAutopilotIfDue } = await import("./lib/server/autopilot");
        await runAutopilotIfDue();
        // Both are off by default and check their own switches, caps and keys.
        const { runAutoReplyIfDue } = await import("./lib/server/autoreply");
        await runAutoReplyIfDue();
        const { runEngageDailyIfDue } = await import("./lib/server/engage");
        await runEngageDailyIfDue();
        // One copy of the database a day, kept in .data/backups on the same disk.
        const { runDailyBackupIfDue } = await import("./lib/server/backup");
        runDailyBackupIfDue();
      } catch (error) {
        console.error("Journey ticker failed", error);
      }
    })();
  }, 20_000);
  timer.unref?.();
  store.__marketingAiTicker = timer;
}
