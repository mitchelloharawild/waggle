import type { WeatherDay, WeatherHour } from "@/lib/hive/schedule";

/** A forecast day whose hours are alike, except those given by hour. */
export function forecastDay(date: string, all: Partial<WeatherHour> = {}, byHour: Record<number, Partial<WeatherHour>> = {}): WeatherDay {
  return { date, hours: [10, 11, 12, 13, 14, 15].map((hour) => ({ temp: 24, rain: 0, chance: 10, wind: 12, ...all, ...byHour[hour], hour })) };
}
