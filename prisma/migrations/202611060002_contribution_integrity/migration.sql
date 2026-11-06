CREATE FUNCTION synyp_contribution_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  IF NEW.status<>'PENDING' OR NEW."decidedAt" IS NOT NULL THEN RAISE EXCEPTION 'New contribution must await moderation'; END IF;
  IF NOT EXISTS(SELECT 1 FROM "User" WHERE id=NEW."teacherId" AND role='TEACHER') THEN RAISE EXCEPTION 'Teacher required'; END IF;
  IF NEW.kind='REVIEW' THEN
   IF NOT EXISTS(SELECT 1 FROM "Enrollment" e
     JOIN "ParentGroupRelationship" r ON r.id=e."relationshipId"
     JOIN "Group" g ON g.id=r."groupId"
     JOIN "Application" a ON a.id=e."applicationId"
     JOIN "User" u ON u.id=r."parentId"
     WHERE e.id=NEW."enrollmentId" AND r."parentId"=NEW."parentId" AND g."teacherId"=NEW."teacherId"
       AND a.status='APPROVED' AND u.role='PARENT' AND u."emailVerified" AND NOT u.suspended)
    THEN RAISE EXCEPTION 'Approved platform enrollment required'; END IF;
  END IF;
  IF NEW.kind='REPLY' AND NOT EXISTS(SELECT 1 FROM "TeacherContribution"
    WHERE kind='REVIEW' AND status='APPROVED' AND "teacherId"=NEW."teacherId" AND "parentId"=NEW."parentId")
   THEN RAISE EXCEPTION 'Published review required'; END IF;
 ELSE
  IF (to_jsonb(NEW)-'status'-'reason'-'decidedAt') IS DISTINCT FROM (to_jsonb(OLD)-'status'-'reason'-'decidedAt')
   THEN RAISE EXCEPTION 'Contribution content is immutable'; END IF;
  IF NEW.status<>OLD.status AND NOT (
   (OLD.status='PENDING' AND NEW.status IN ('APPROVED','REJECTED','RETIRED'))
   OR (OLD.status='APPROVED' AND NEW.status='RETIRED'))
   THEN RAISE EXCEPTION 'Invalid moderation transition'; END IF;
 END IF;
 IF NEW.status IN ('APPROVED','REJECTED') AND NEW."decidedAt" IS NULL THEN RAISE EXCEPTION 'Decision timestamp required'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER contribution_guard BEFORE INSERT OR UPDATE ON "TeacherContribution" FOR EACH ROW EXECUTE FUNCTION synyp_contribution_guard();
REVOKE ALL ON FUNCTION synyp_contribution_guard() FROM PUBLIC;
