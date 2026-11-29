import type { ChatBadge } from "@/types";

/** «Важные» сообщения: от автора эфира и модераторов, а также события канала. */
export function isImportant(badge: ChatBadge | undefined): boolean {
  return badge?.type === "broadcaster" || badge?.type === "moderator";
}
