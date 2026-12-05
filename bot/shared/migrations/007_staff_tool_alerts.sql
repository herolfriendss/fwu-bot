-- FWU — alerte d'abus étendue aux outils 6+ (DOG, WAKEUP, WAOUF, LOCKNAME) : nouveau type « tools ».
ALTER TABLE staff_abuse_alerts DROP CONSTRAINT IF EXISTS staff_abuse_alerts_kind_check;
ALTER TABLE staff_abuse_alerts ADD CONSTRAINT staff_abuse_alerts_kind_check CHECK (kind IN ('burst', 'repeat', 'tools'));
