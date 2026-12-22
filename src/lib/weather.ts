/** Location rounding for weather lookups. Exact locations are never stored or sent. */

/** Round a coordinate to 0.1 degrees, about 11 km. */
export function roundCoordinate(value: number): number {
  return Math.round(value * 10) / 10;
}

/** The cache key shared by every site in the same 0.1 degree cell. */
export function weatherCell(lat: number, lon: number): string {
  return `${roundCoordinate(lat).toFixed(1)},${roundCoordinate(lon).toFixed(1)}`;
}
