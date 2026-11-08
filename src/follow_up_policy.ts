export type FollowUpDecision = "wait" | "deliver";

export function decideFollowUp(followUpAt: string, now: Date): FollowUpDecision {
  const dueAt = new Date(followUpAt);
  if (Number.isNaN(dueAt.getTime())) throw new Error("Invalid follow-up timestamp");
  return dueAt.getTime() <= now.getTime() ? "deliver" : "wait";
}
