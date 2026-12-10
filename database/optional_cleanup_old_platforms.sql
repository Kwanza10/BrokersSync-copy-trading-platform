-- OPTIONAL, MANUAL clean-up after MT4 / MT5 support was removed.
-- Nothing here runs by itself. Read it, then run the parts you want by hand.
--
-- A fresh database made from schema.sql no longer has MT4 / MT5 anywhere.
-- A database that already existed keeps whatever it had: old rows, the old
-- CHECK rules and the old bridge_commands table. The app ignores all of
-- that (an old MT account is "skipped" with a clear message if a trade is
-- ever copied to it), so none of this is required.

-- 1) See whether you have any old MT accounts or mappings.
SELECT platform, COUNT(*) AS accounts FROM broker_accounts GROUP BY platform;
SELECT source_platform, target_platform, COUNT(*) AS mappings
  FROM symbol_mappings GROUP BY source_platform, target_platform;

-- 2) If the counts above show only 'tradelocker', these are safe:
-- DROP TABLE IF EXISTS bridge_commands;

-- 3) If you do have old MT rows and want them gone, switch them off first
--    (reversible) rather than deleting them:
-- UPDATE broker_accounts SET status = 'disabled', updated_at = NOW()
--  WHERE platform IN ('mt4', 'mt5');
