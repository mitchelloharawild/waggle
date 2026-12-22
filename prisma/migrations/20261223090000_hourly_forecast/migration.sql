-- Forecasts are now stored by the hour; the old ones are fetched again.
DELETE FROM "Weather" WHERE "kind" = 'forecast';
UPDATE "Site" SET "goodDay" = "goodDay" || '{"maxRainChance": 30}'::jsonb;
