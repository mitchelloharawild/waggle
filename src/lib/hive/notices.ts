/** Notices about boxes that two phones put in different colonies. */
import type { NoticeRow } from "./types";

/** How long a notice shows. */
export const NOTICE_DAYS = 14;

/** The notices still to show, also from a copy made a while ago. */
export function currentNotices(notices: NoticeRow[], now: Date): NoticeRow[] {
  return notices.filter((n) => Date.parse(n.at) >= now.getTime() - NOTICE_DAYS * 86_400_000);
}
