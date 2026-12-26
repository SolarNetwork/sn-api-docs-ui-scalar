-- Seed the SolarNet development database for end-to-end checks of this site.
--
-- Run it against the development database only, from the repository root:
--
--     psql -h localhost -U solarnet -d solarnetwork -f src/test/e2e/seed-dev-db.sql
--
-- It adds to the account of the tester@localhost user:
--
--  * nodes 901 and 902;
--  * a User token (ID FgTAqJkH7D3MwAWfIklH) and a ReadNodeData token for node 901 only
--    (ID GWPHbtKcZsgIW9qHCt4H), whose secrets are below;
--  * two days of five-minute datum, up to the current hour, for three streams: /e2e/meter and
--    /e2e/pv on node 901, and /e2e/meter on node 902;
--  * the same for one location stream, /e2e/weather on location 1, with stream metadata;
--  * the hourly, daily and monthly aggregates of that datum.
--
-- It stops without changing anything when there is no tester@localhost user, so it cannot add
-- tokens to a real database. Running it again keeps the nodes and tokens and adds the datum
-- since the last run.

\set ON_ERROR_STOP on

BEGIN;

CREATE TEMPORARY TABLE e2e_user ON COMMIT DROP AS
SELECT id FROM solaruser.user_user WHERE email = 'tester@localhost';

DO $$
BEGIN
	IF (SELECT count(*) FROM e2e_user) <> 1 THEN
		RAISE EXCEPTION 'There is no tester@localhost user: this is not the development database.';
	END IF;
END
$$;

INSERT INTO solarnet.sn_node (node_id, loc_id, node_name)
VALUES (901, 1, 'E2E node 901'), (902, 1, 'E2E node 902')
ON CONFLICT (node_id) DO NOTHING;

INSERT INTO solaruser.user_node (node_id, user_id, disp_name)
SELECT n, e2e_user.id, 'E2E node ' || n
FROM e2e_user, unnest(ARRAY[901, 902]) AS n
ON CONFLICT (node_id) DO NOTHING;

INSERT INTO solaruser.user_auth_token
	(auth_token, user_id, auth_secret, status, token_type, disp_name, jpolicy)
SELECT t.auth_token, e2e_user.id, t.auth_secret, 'Active', t.token_type::solaruser.user_auth_token_type,
	t.disp_name, t.jpolicy::jsonb
FROM e2e_user, (VALUES
	('FgTAqJkH7D3MwAWfIklH', '1N56rXFwmVhSZ3fQmT3WmK3sv5HiGRkR', 'User', 'E2E user token', NULL),
	('GWPHbtKcZsgIW9qHCt4H', 'ZPT40zYrBHC9UXmrJOekirRZomD0hgls', 'ReadNodeData', 'E2E node 901 data token',
		'{"nodeIds":[901]}')
) AS t(auth_token, auth_secret, token_type, disp_name, jpolicy)
ON CONFLICT (auth_token) DO NOTHING;

-- five-minute datum: watts follows a daily curve, wattHours accumulates it
SELECT count(solardatm.store_datum(ts, s.node, s.source, ts, jsonb_build_object(
		'i', jsonb_build_object(
			'watts', round(s.base + s.amp * sin(2 * pi() * extract(epoch FROM ts) / 86400)),
			'voltage', 230),
		'a', jsonb_build_object(
			'wattHours', round(s.base * extract(epoch FROM ts - '2026-01-01Z'::timestamptz) / 3600)),
		's', jsonb_build_object('phase', 'PhaseA')
	)::text, TRUE)) AS datum_stored
FROM generate_series(date_trunc('hour', now()) - interval '2 days', date_trunc('hour', now()),
	interval '5 minutes') AS ts,
	(VALUES (901, '/e2e/meter', 1500, 1000), (901, '/e2e/pv', 2500, 2500),
		(902, '/e2e/meter', 800, 300)) AS s(node, source, base, amp);

-- five-minute location datum: temperature follows a daily curve
SELECT count(solardatm.store_loc_datum(ts, 1, '/e2e/weather', ts, jsonb_build_object(
		'i', jsonb_build_object(
			'temp', round((15 + 5 * sin(2 * pi() * extract(epoch FROM ts) / 86400))::numeric, 1),
			'humidity', 70),
		's', jsonb_build_object('sky', 'Clear')
	)::text, TRUE)) AS loc_datum_stored
FROM generate_series(date_trunc('hour', now()) - interval '2 days', date_trunc('hour', now()),
	interval '5 minutes') AS ts;

UPDATE solardatm.da_loc_datm_meta
SET jdata = '{"m":{"name":"E2E weather"},"pm":{"temp":{"unit":"degC"}}}'::jsonb
WHERE loc_id = 1 AND source_id = '/e2e/weather' AND jdata IS NULL;

-- compute the aggregates the datum made stale: hours, then the days and months they mark
DO $$
DECLARE
	kind CHARACTER;
BEGIN
	FOREACH kind IN ARRAY ARRAY['h', 'd', 'M'] LOOP
		LOOP
			PERFORM solardatm.process_one_agg_stale_datm(kind);
			EXIT WHEN NOT FOUND;
		END LOOP;
	END LOOP;
END
$$;

COMMIT;
