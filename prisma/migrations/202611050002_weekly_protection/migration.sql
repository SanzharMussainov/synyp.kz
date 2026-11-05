BEGIN;
CREATE FUNCTION synyp_week_terms_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW.tariff IS DISTINCT FROM OLD.tariff OR NEW.currency IS DISTINCT FROM OLD.currency
 OR (OLD."agreedLessonTiyn" IS NOT NULL AND NEW."agreedLessonTiyn" IS DISTINCT FROM OLD."agreedLessonTiyn")
 OR (OLD."termsAppliedAt" IS NOT NULL AND NEW."termsAppliedAt" IS DISTINCT FROM OLD."termsAppliedAt")
 OR (OLD."agreedTimezone" IS NOT NULL AND NEW."agreedTimezone" IS DISTINCT FROM OLD."agreedTimezone")
 OR (OLD."weekStart" IS NOT NULL AND NEW."weekStart" IS DISTINCT FROM OLD."weekStart") THEN
   RAISE EXCEPTION 'Commission terms locked' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER week_terms_guard BEFORE UPDATE ON "ParentGroupRelationship" FOR EACH ROW EXECUTE FUNCTION synyp_week_terms_guard();
CREATE FUNCTION synyp_week_lesson_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM "Enrollment" e JOIN "Application" a ON a.id=e."applicationId"
 JOIN "ParentGroupRelationship" r ON r.id=e."relationshipId"
 WHERE e.id=NEW."enrollmentId" AND r.id=NEW."relationshipId" AND r.tariff='ONE_WEEK_LESSON_VALUE'
 AND r."agreedLessonTiyn">0 AND a.status='APPROVED'
 AND NEW."localDate" BETWEEN (e."startedAt" AT TIME ZONE r."agreedTimezone")::date
 AND (coalesce(e."endedAt",now()) AT TIME ZONE r."agreedTimezone")::date) THEN
 RAISE EXCEPTION 'Ineligible enrollment or lesson date' USING ERRCODE='23514';
 END IF; RETURN NEW;
END $$;
CREATE TRIGGER weekly_lesson_guard BEFORE INSERT ON "CommissionLesson" FOR EACH ROW EXECUTE FUNCTION synyp_week_lesson_guard();
COMMIT;
