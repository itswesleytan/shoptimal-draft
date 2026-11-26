-- Decision 0008: a trip is "planned" until its first tap reaches the server.
-- On its own because Postgres can't use a new enum value in the same transaction that adds
-- it; 20261127000500_planned_trips.sql uses it.
alter type public.trip_status add value if not exists 'planned' before 'in_progress';
