/** Support queue rules. Pure, so they are unit tested. */

export type QueueTicket = { status: string; priority: boolean; updatedAt: Date; createdAt: Date };

const statusRank: Record<string, number> = { OPEN: 0, ANSWERED: 1, CLOSED: 2 };

/** Owner's queue: open before answered before closed; priority first within each; then oldest waiting first. */
export function sortQueue<T extends QueueTicket>(tickets: T[]): T[] {
  return [...tickets].sort((a, b) => (statusRank[a.status] ?? 3) - (statusRank[b.status] ?? 3) || Number(b.priority) - Number(a.priority) || a.updatedAt.getTime() - b.updatedAt.getTime());
}

/** What the school is promised. */
export const responseTarget = (priority: boolean) => (priority ? "We reply within 4 working hours." : "We reply within 2 working days.");

export const statusLabel: Record<string, string> = { OPEN: "Waiting for us", ANSWERED: "Answered", CLOSED: "Closed" };
