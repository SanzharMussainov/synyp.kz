-- Administrator revision of the first commission week after it was fixed by the first
-- issued statement (owner decision of 8 November 2026). Append-only: a revision records
-- one decision (APPROVED or REJECTED); pending cases are derived from the ledger and are
-- never stored. Issued statements, their lines and "weekStart" stay unchanged.

-- CreateTable
CREATE TABLE "CommissionWeekRevision" (
    "id" TEXT NOT NULL,
    "relationshipId" TEXT NOT NULL,
    "sequence" INTEGER NOT NULL,
    "decisionKey" VARCHAR(64) NOT NULL,
    "basis" TEXT NOT NULL,
    "previousStart" DATE NOT NULL,
    "proposedStart" DATE NOT NULL,
    "previousTargetTiyn" BIGINT NOT NULL,
    "proposedTargetTiyn" BIGINT NOT NULL,
    "differenceTiyn" BIGINT NOT NULL,
    "billedBeforeTiyn" BIGINT NOT NULL,
    "decision" "FinanceDecision" NOT NULL,
    "reason" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "CommissionWeekRevision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "CommissionWeekRevisionSource" (
    "revisionId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "lessonId" TEXT NOT NULL,
    "window" TEXT NOT NULL,

    CONSTRAINT "CommissionWeekRevisionSource_pkey" PRIMARY KEY ("revisionId","eventId")
);

-- CreateIndex
CREATE UNIQUE INDEX "CommissionWeekRevision_decisionKey_key" ON "CommissionWeekRevision"("decisionKey");

-- CreateIndex
CREATE UNIQUE INDEX "CommissionWeekRevision_relationshipId_sequence_key" ON "CommissionWeekRevision"("relationshipId", "sequence");

-- AddForeignKey
ALTER TABLE "CommissionWeekRevision" ADD CONSTRAINT "CommissionWeekRevision_relationshipId_fkey" FOREIGN KEY ("relationshipId") REFERENCES "ParentGroupRelationship"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionWeekRevisionSource" ADD CONSTRAINT "CommissionWeekRevisionSource_revisionId_fkey" FOREIGN KEY ("revisionId") REFERENCES "CommissionWeekRevision"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionWeekRevisionSource" ADD CONSTRAINT "CommissionWeekRevisionSource_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TuitionEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "CommissionWeekRevisionSource" ADD CONSTRAINT "CommissionWeekRevisionSource_lessonId_fkey" FOREIGN KEY ("lessonId") REFERENCES "CommissionLesson"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Invariants that Prisma cannot express.
ALTER TABLE "CommissionWeekRevision" ADD CONSTRAINT week_revision_values CHECK (
  "sequence" > 0
  AND "decisionKey" ~ '^[0-9a-f]{64}$'
  AND "basis" = 'EARLIER_APPROVED_LESSON'
  AND "proposedStart" < "previousStart"
  AND "previousTargetTiyn" >= 0 AND "proposedTargetTiyn" >= 0
  AND "differenceTiyn" = "proposedTargetTiyn" - "previousTargetTiyn"
  AND (("decision" = 'APPROVED' AND "reason" = 'LATE_DECLARATION_VERIFIED')
    OR ("decision" = 'REJECTED' AND "reason" IN ('NOT_CONFIRMED', 'DECLARATION_ERROR')))
);
ALTER TABLE "CommissionWeekRevisionSource" ADD CONSTRAINT week_revision_source_window CHECK ("window" IN ('PREVIOUS', 'PROPOSED', 'BOTH'));

-- A revision continues the relationship's history: next sequence number, starting from
-- the week in force (latest approved revision or the fixed "weekStart"), decided by an
-- active administrator. The relationship row lock serialises concurrent decisions.
CREATE FUNCTION synyp_week_revision_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE r "ParentGroupRelationship"%ROWTYPE; last_sequence integer; in_force date;
BEGIN
 SELECT * INTO r FROM "ParentGroupRelationship" WHERE "id"=NEW."relationshipId" FOR UPDATE;
 IF r."tariff" IS DISTINCT FROM 'ONE_WEEK_LESSON_VALUE' OR r."weekStart" IS NULL THEN
  RAISE EXCEPTION 'Week revision requires a fixed weekly commission' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM "User" WHERE "id"=NEW."actorId" AND "role"='ADMIN' AND "suspended"=false) THEN
  RAISE EXCEPTION 'Week revision requires an administrator' USING ERRCODE='23514';
 END IF;
 SELECT COALESCE(max("sequence"),0) INTO last_sequence FROM "CommissionWeekRevision" WHERE "relationshipId"=NEW."relationshipId";
 IF NEW."sequence" <> last_sequence + 1 THEN
  RAISE EXCEPTION 'Week revision sequence mismatch' USING ERRCODE='23514';
 END IF;
 SELECT "proposedStart" INTO in_force FROM "CommissionWeekRevision"
  WHERE "relationshipId"=NEW."relationshipId" AND "decision"='APPROVED' ORDER BY "sequence" DESC LIMIT 1;
 IF NEW."previousStart" IS DISTINCT FROM COALESCE(in_force, r."weekStart") THEN
  RAISE EXCEPTION 'Week revision must start from the week in force' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER week_revision_guard BEFORE INSERT ON "CommissionWeekRevision" FOR EACH ROW EXECUTE FUNCTION synyp_week_revision_guard();

-- Sources are written only in the deciding transaction and must be non-reversal events
-- of the same relationship and of the named lesson.
CREATE FUNCTION synyp_week_revision_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE creating_xid text; relationship text;
BEGIN
 SELECT xmin::text, "relationshipId" INTO creating_xid, relationship FROM "CommissionWeekRevision" WHERE "id"=NEW."revisionId";
 IF creating_xid IS DISTINCT FROM mod(txid_current(),4294967296)::text THEN
  RAISE EXCEPTION 'Week revision is sealed' USING ERRCODE='23514';
 END IF;
 IF NOT EXISTS (SELECT 1 FROM "TuitionEvent" e WHERE e."id"=NEW."eventId" AND e."relationshipId"=relationship
   AND e."lessonId"=NEW."lessonId" AND e."kind"<>'REVERSAL') THEN
  RAISE EXCEPTION 'Invalid week revision source' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER week_revision_source_guard BEFORE INSERT ON "CommissionWeekRevisionSource" FOR EACH ROW EXECUTE FUNCTION synyp_week_revision_source_guard();

-- Decisions are append-only like the rest of the financial ledger.
CREATE TRIGGER finance_immutable BEFORE UPDATE OR DELETE ON "CommissionWeekRevision" FOR EACH ROW EXECUTE FUNCTION synyp_finance_immutable();
CREATE TRIGGER finance_immutable BEFORE UPDATE OR DELETE ON "CommissionWeekRevisionSource" FOR EACH ROW EXECUTE FUNCTION synyp_finance_immutable();
REVOKE ALL ON FUNCTION synyp_week_revision_guard() FROM PUBLIC;
REVOKE ALL ON FUNCTION synyp_week_revision_source_guard() FROM PUBLIC;
