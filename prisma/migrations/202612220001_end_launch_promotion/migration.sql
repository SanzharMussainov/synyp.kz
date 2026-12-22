-- Owner decision of 22 December 2026: the launch promotion (migration 202611300001) ends
-- when this migration is applied, not on 1 January 2027. New parent-group relationships
-- get ONE_WEEK_LESSON_VALUE from that moment. Relationships that already have LAUNCH_FREE
-- keep it: the tariff of a relationship never changes, so the guards stay in place.
-- An end that has already passed is not moved forward.
UPDATE synyp_admin.commission_promotion
   SET ends_at = LEAST(ends_at, date_trunc('milliseconds', now()))
 WHERE tariff = 'LAUNCH_FREE';
