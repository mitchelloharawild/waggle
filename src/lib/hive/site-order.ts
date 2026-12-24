/** The order of the colonies of a site, as someone put them. Pure. */

/** Colonies in the site's order. Any it does not name, such as new ones, come last in the order they were given. */
export function inSiteOrder<T extends { id: string }>(colonies: T[], order: string[] | null | undefined): T[] {
  const place = new Map((order ?? []).map((id, i) => [id, i]));
  return colonies.toSorted((a, b) => (place.get(a.id) ?? Infinity) - (place.get(b.id) ?? Infinity) || 0);
}

/** The order after one went a place up or down, or null at the end. */
export function movedBy(order: string[], id: string, by: 1 | -1): string[] | null {
  const from = order.indexOf(id);
  const to = from + by;
  return from < 0 || to < 0 || to >= order.length ? null : order.toSpliced(from, 1).toSpliced(to, 0, id);
}
