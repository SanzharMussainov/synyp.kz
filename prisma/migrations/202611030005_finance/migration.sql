-- CreateEnum
CREATE TYPE "TuitionKind" AS ENUM ('PAYMENT', 'REFUND', 'REVERSAL');

-- CreateEnum
CREATE TYPE "FinanceDecision" AS ENUM ('APPROVED', 'REJECTED');

-- CreateEnum
CREATE TYPE "StatementActionKind" AS ENUM ('DISPUTE', 'RESOLVE', 'CANCEL');

-- CreateTable
CREATE TABLE "TuitionEvent" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "relationshipId" TEXT NOT NULL,
    "enrollmentId" TEXT NOT NULL,
    "serviceMonth" VARCHAR(7) NOT NULL,
    "kind" "TuitionKind" NOT NULL,
    "amountTiyn" BIGINT NOT NULL,
    "originalId" TEXT,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TuitionEvent_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "TuitionReview" (
    "id" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "decision" "FinanceDecision" NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "TuitionReview_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceRequest" (
    "id" TEXT NOT NULL,
    "actorId" TEXT NOT NULL,
    "requestId" TEXT NOT NULL,
    "fingerprint" TEXT NOT NULL,
    "resultId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceRequest_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceStatement" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "billingMonth" VARCHAR(7) NOT NULL,
    "amountTiyn" BIGINT NOT NULL,
    "issuedBy" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceStatement_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceLine" (
    "id" TEXT NOT NULL,
    "statementId" TEXT NOT NULL,
    "relationshipId" TEXT NOT NULL,
    "serviceMonth" VARCHAR(7) NOT NULL,
    "netTiyn" BIGINT NOT NULL,
    "targetTiyn" BIGINT NOT NULL,
    "previousTiyn" BIGINT NOT NULL,
    "amountTiyn" BIGINT NOT NULL,
    "rateBps" INTEGER NOT NULL,
    "monthLimit" INTEGER NOT NULL,
    "qualifyingPosition" INTEGER,

    CONSTRAINT "FinanceLine_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceLineSource" (
    "lineId" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,

    CONSTRAINT "FinanceLineSource_pkey" PRIMARY KEY ("lineId","eventId")
);

-- CreateTable
CREATE TABLE "FinanceStatementAction" (
    "id" TEXT NOT NULL,
    "statementId" TEXT NOT NULL,
    "kind" "StatementActionKind" NOT NULL,
    "actorId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceStatementAction_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceCompensation" (
    "id" TEXT NOT NULL,
    "lineId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "amountTiyn" BIGINT NOT NULL,

    CONSTRAINT "FinanceCompensation_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceTransfer" (
    "id" TEXT NOT NULL,
    "statementId" TEXT NOT NULL,
    "amountTiyn" BIGINT NOT NULL,
    "paymentDate" VARCHAR(10) NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceTransfer_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceTransferDecision" (
    "id" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "decision" "FinanceDecision" NOT NULL,
    "actorId" TEXT NOT NULL,
    "reason" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceTransferDecision_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceReceipt" (
    "id" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "bankReference" TEXT NOT NULL,
    "amountTiyn" BIGINT NOT NULL,
    "actorId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceReceipt_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceCredit" (
    "id" TEXT NOT NULL,
    "teacherId" TEXT NOT NULL,
    "amountTiyn" BIGINT NOT NULL,
    "receiptId" TEXT,
    "statementId" TEXT,
    "actionId" TEXT,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceCredit_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceCreditReversal" (
    "id" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "actionId" TEXT NOT NULL,
    "amountTiyn" BIGINT NOT NULL,

    CONSTRAINT "FinanceCreditReversal_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "FinanceAllocation" (
    "id" TEXT NOT NULL,
    "creditId" TEXT NOT NULL,
    "statementId" TEXT NOT NULL,
    "amountTiyn" BIGINT NOT NULL,
    "createdAt" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "FinanceAllocation_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "TuitionEvent_teacherId_serviceMonth_idx" ON "TuitionEvent"("teacherId", "serviceMonth");

-- CreateIndex
CREATE INDEX "TuitionEvent_originalId_idx" ON "TuitionEvent"("originalId");

-- CreateIndex
CREATE INDEX "TuitionEvent_relationshipId_serviceMonth_idx" ON "TuitionEvent"("relationshipId", "serviceMonth");

-- CreateIndex
CREATE UNIQUE INDEX "TuitionReview_eventId_key" ON "TuitionReview"("eventId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceRequest_actorId_requestId_key" ON "FinanceRequest"("actorId", "requestId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceStatement_teacherId_billingMonth_key" ON "FinanceStatement"("teacherId", "billingMonth");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceLine_statementId_relationshipId_serviceMonth_key" ON "FinanceLine"("statementId", "relationshipId", "serviceMonth");

-- CreateIndex
CREATE INDEX "FinanceStatementAction_statementId_createdAt_idx" ON "FinanceStatementAction"("statementId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceCompensation_lineId_key" ON "FinanceCompensation"("lineId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceTransferDecision_transferId_key" ON "FinanceTransferDecision"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceReceipt_transferId_key" ON "FinanceReceipt"("transferId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceReceipt_bankReference_key" ON "FinanceReceipt"("bankReference");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceCredit_receiptId_key" ON "FinanceCredit"("receiptId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceCredit_statementId_key" ON "FinanceCredit"("statementId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceCredit_actionId_key" ON "FinanceCredit"("actionId");

-- CreateIndex
CREATE INDEX "FinanceCredit_teacherId_createdAt_idx" ON "FinanceCredit"("teacherId", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceCreditReversal_creditId_key" ON "FinanceCreditReversal"("creditId");

-- CreateIndex
CREATE UNIQUE INDEX "FinanceAllocation_creditId_statementId_key" ON "FinanceAllocation"("creditId", "statementId");

-- CreateIndex
CREATE UNIQUE INDEX "Enrollment_id_relationshipId_key" ON "Enrollment"("id", "relationshipId");

-- AddForeignKey
ALTER TABLE "TuitionEvent" ADD CONSTRAINT "TuitionEvent_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TuitionEvent" ADD CONSTRAINT "TuitionEvent_relationshipId_fkey" FOREIGN KEY ("relationshipId") REFERENCES "ParentGroupRelationship"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TuitionEvent" ADD CONSTRAINT "TuitionEvent_enrollmentId_relationshipId_fkey" FOREIGN KEY ("enrollmentId", "relationshipId") REFERENCES "Enrollment"("id", "relationshipId") ON DELETE RESTRICT ON UPDATE NO ACTION;

-- AddForeignKey
ALTER TABLE "TuitionEvent" ADD CONSTRAINT "TuitionEvent_originalId_fkey" FOREIGN KEY ("originalId") REFERENCES "TuitionEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "TuitionReview" ADD CONSTRAINT "TuitionReview_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TuitionEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceRequest" ADD CONSTRAINT "FinanceRequest_actorId_fkey" FOREIGN KEY ("actorId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceStatement" ADD CONSTRAINT "FinanceStatement_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceLine" ADD CONSTRAINT "FinanceLine_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "FinanceStatement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceLine" ADD CONSTRAINT "FinanceLine_relationshipId_fkey" FOREIGN KEY ("relationshipId") REFERENCES "ParentGroupRelationship"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceLineSource" ADD CONSTRAINT "FinanceLineSource_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "FinanceLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceLineSource" ADD CONSTRAINT "FinanceLineSource_eventId_fkey" FOREIGN KEY ("eventId") REFERENCES "TuitionEvent"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceStatementAction" ADD CONSTRAINT "FinanceStatementAction_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "FinanceStatement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCompensation" ADD CONSTRAINT "FinanceCompensation_lineId_fkey" FOREIGN KEY ("lineId") REFERENCES "FinanceLine"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCompensation" ADD CONSTRAINT "FinanceCompensation_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "FinanceStatementAction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransfer" ADD CONSTRAINT "FinanceTransfer_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "FinanceStatement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceTransferDecision" ADD CONSTRAINT "FinanceTransferDecision_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "FinanceTransfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceReceipt" ADD CONSTRAINT "FinanceReceipt_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "FinanceTransfer"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCredit" ADD CONSTRAINT "FinanceCredit_teacherId_fkey" FOREIGN KEY ("teacherId") REFERENCES "User"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCredit" ADD CONSTRAINT "FinanceCredit_receiptId_fkey" FOREIGN KEY ("receiptId") REFERENCES "FinanceReceipt"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCredit" ADD CONSTRAINT "FinanceCredit_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "FinanceStatement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCredit" ADD CONSTRAINT "FinanceCredit_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "FinanceStatementAction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCreditReversal" ADD CONSTRAINT "FinanceCreditReversal_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "FinanceCredit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceCreditReversal" ADD CONSTRAINT "FinanceCreditReversal_actionId_fkey" FOREIGN KEY ("actionId") REFERENCES "FinanceStatementAction"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceAllocation" ADD CONSTRAINT "FinanceAllocation_creditId_fkey" FOREIGN KEY ("creditId") REFERENCES "FinanceCredit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "FinanceAllocation" ADD CONSTRAINT "FinanceAllocation_statementId_fkey" FOREIGN KEY ("statementId") REFERENCES "FinanceStatement"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Financial records are append-only. Runtime must additionally use a restricted
-- database role before production; migration/test owner can still TRUNCATE.
CREATE FUNCTION synyp_finance_immutable() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN RAISE EXCEPTION 'Financial records are immutable' USING ERRCODE='23514'; END;
$$;
DO $$ DECLARE t text; BEGIN
 FOREACH t IN ARRAY ARRAY['TuitionEvent','TuitionReview','FinanceRequest','FinanceStatement','FinanceLine','FinanceLineSource','FinanceStatementAction','FinanceCompensation','FinanceTransfer','FinanceTransferDecision','FinanceReceipt','FinanceCredit','FinanceCreditReversal','FinanceAllocation'] LOOP
  EXECUTE format('CREATE TRIGGER finance_immutable BEFORE UPDATE OR DELETE ON %I FOR EACH ROW EXECUTE FUNCTION synyp_finance_immutable()',t);
 END LOOP;
END $$;
ALTER TABLE "TuitionEvent" ADD CONSTRAINT tuition_amount CHECK ("amountTiyn">0), ADD CONSTRAINT tuition_month CHECK ("serviceMonth" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$'), ADD CONSTRAINT tuition_original CHECK (("kind"='PAYMENT' AND "originalId" IS NULL) OR ("kind"<>'PAYMENT' AND "originalId" IS NOT NULL));
CREATE UNIQUE INDEX tuition_one_reversal ON "TuitionEvent"("originalId") WHERE "kind"='REVERSAL';
CREATE UNIQUE INDEX statement_one_cancel ON "FinanceStatementAction"("statementId") WHERE "kind"='CANCEL';
ALTER TABLE "FinanceStatement" ADD CONSTRAINT statement_month CHECK ("billingMonth" ~ '^20[0-9]{2}-(0[1-9]|1[0-2])$');
ALTER TABLE "FinanceLine" ADD CONSTRAINT line_values CHECK ("netTiyn">=0 AND "targetTiyn">=0 AND "targetTiyn"="previousTiyn"+"amountTiyn" AND "rateBps" BETWEEN 0 AND 10000 AND "monthLimit">0 AND ("qualifyingPosition" IS NULL OR "qualifyingPosition">0));
ALTER TABLE "FinanceTransfer" ADD CONSTRAINT transfer_amount CHECK ("amountTiyn">0);
ALTER TABLE "FinanceReceipt" ADD CONSTRAINT receipt_amount CHECK ("amountTiyn">0);
ALTER TABLE "FinanceCredit" ADD CONSTRAINT credit_source CHECK (num_nonnulls("receiptId","statementId","actionId")=1), ADD CONSTRAINT credit_amount CHECK ("amountTiyn">0);
ALTER TABLE "FinanceCreditReversal" ADD CONSTRAINT credit_reversal_amount CHECK ("amountTiyn">0);
ALTER TABLE "FinanceAllocation" ADD CONSTRAINT allocation_amount CHECK ("amountTiyn">0);

CREATE FUNCTION synyp_tuition_reference() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner text; platform_id text; o "TuitionEvent"%ROWTYPE;
BEGIN
 SELECT g."teacherId",en."applicationId" INTO owner,platform_id FROM "Enrollment" en JOIN "ParentGroupRelationship" r ON r."id"=en."relationshipId" JOIN "Group" g ON g."id"=r."groupId" WHERE en."id"=NEW."enrollmentId" AND r."id"=NEW."relationshipId";
 IF owner IS DISTINCT FROM NEW."teacherId" OR platform_id IS NULL THEN RAISE EXCEPTION 'Only matching platform enrollment is allowed' USING ERRCODE='23514'; END IF;
 IF NEW."originalId" IS NOT NULL THEN
  SELECT * INTO o FROM "TuitionEvent" WHERE "id"=NEW."originalId";
  IF o."teacherId" IS DISTINCT FROM NEW."teacherId" OR o."enrollmentId" IS DISTINCT FROM NEW."enrollmentId" OR o."serviceMonth" IS DISTINCT FROM NEW."serviceMonth" OR o."relationshipId" IS DISTINCT FROM NEW."relationshipId" OR o."kind"='REVERSAL' OR (NEW."kind"='REFUND' AND o."kind"<>'PAYMENT') OR (NEW."kind"='REVERSAL' AND NEW."amountTiyn"<>o."amountTiyn") THEN RAISE EXCEPTION 'Invalid tuition correction' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER tuition_reference BEFORE INSERT ON "TuitionEvent" FOR EACH ROW EXECUTE FUNCTION synyp_tuition_reference();

CREATE FUNCTION synyp_finance_line_owner() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE statement_owner text; relation_owner text;
BEGIN
 SELECT "teacherId" INTO statement_owner FROM "FinanceStatement" WHERE "id"=NEW."statementId";
 SELECT g."teacherId" INTO relation_owner FROM "ParentGroupRelationship" r JOIN "Group" g ON g."id"=r."groupId" WHERE r."id"=NEW."relationshipId";
 IF statement_owner IS DISTINCT FROM relation_owner THEN RAISE EXCEPTION 'Statement owner mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER line_owner BEFORE INSERT ON "FinanceLine" FOR EACH ROW EXECUTE FUNCTION synyp_finance_line_owner();
CREATE FUNCTION synyp_statement_total() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF NEW."amountTiyn"<>(SELECT COALESCE(sum("amountTiyn"),0) FROM "FinanceLine" WHERE "statementId"=NEW."id") THEN RAISE EXCEPTION 'Statement total mismatch' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE CONSTRAINT TRIGGER statement_total AFTER INSERT ON "FinanceStatement" DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION synyp_statement_total();

CREATE FUNCTION synyp_credit_allocation() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE c "FinanceCredit"%ROWTYPE; s "FinanceStatement"%ROWTYPE; used bigint; paid bigint;
BEGIN
 SELECT * INTO c FROM "FinanceCredit" WHERE "id"=NEW."creditId" FOR UPDATE;
 SELECT * INTO s FROM "FinanceStatement" WHERE "id"=NEW."statementId" FOR UPDATE;
 IF c."teacherId" IS DISTINCT FROM s."teacherId" OR s."amountTiyn"<=0 OR EXISTS(SELECT 1 FROM "FinanceStatementAction" WHERE "statementId"=s."id" AND "kind"='CANCEL') OR EXISTS(SELECT 1 FROM "FinanceCreditReversal" WHERE "creditId"=c."id") THEN RAISE EXCEPTION 'Invalid credit destination' USING ERRCODE='23514'; END IF;
 SELECT COALESCE(sum("amountTiyn"),0) INTO used FROM "FinanceAllocation" WHERE "creditId"=c."id";
 SELECT COALESCE(sum("amountTiyn"),0) INTO paid FROM "FinanceAllocation" WHERE "statementId"=s."id";
 IF used+NEW."amountTiyn">c."amountTiyn" OR paid+NEW."amountTiyn">s."amountTiyn" THEN RAISE EXCEPTION 'Credit allocation exceeds available amount' USING ERRCODE='23514'; END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER credit_allocation BEFORE INSERT ON "FinanceAllocation" FOR EACH ROW EXECUTE FUNCTION synyp_credit_allocation();

CREATE FUNCTION synyp_finance_source_guard() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE owner text; amount bigint; used bigint; s "FinanceStatement"%ROWTYPE; l "FinanceLine"%ROWTYPE;
BEGIN
 IF TG_TABLE_NAME='FinanceCredit' THEN
  IF NEW."receiptId" IS NOT NULL THEN SELECT st."teacherId",r."amountTiyn" INTO owner,amount FROM "FinanceReceipt" r JOIN "FinanceTransfer" t ON t."id"=r."transferId" JOIN "FinanceStatement" st ON st."id"=t."statementId" WHERE r."id"=NEW."receiptId";
  ELSIF NEW."statementId" IS NOT NULL THEN SELECT "teacherId",-"amountTiyn" INTO owner,amount FROM "FinanceStatement" WHERE "id"=NEW."statementId";
  ELSE SELECT st.* INTO s FROM "FinanceStatementAction" a JOIN "FinanceStatement" st ON st."id"=a."statementId" WHERE a."id"=NEW."actionId" AND a."kind"='CANCEL';owner=s."teacherId";SELECT COALESCE(sum("amountTiyn"),0) INTO amount FROM "FinanceAllocation" WHERE "statementId"=s."id"; END IF;
  IF owner IS DISTINCT FROM NEW."teacherId" OR amount IS DISTINCT FROM NEW."amountTiyn" THEN RAISE EXCEPTION 'Credit source mismatch' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='FinanceReceipt' THEN
  SELECT "amountTiyn" INTO amount FROM "FinanceTransfer" WHERE "id"=NEW."transferId";
  IF amount IS DISTINCT FROM NEW."amountTiyn" THEN RAISE EXCEPTION 'Receipt mismatch' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='FinanceCompensation' THEN
  SELECT * INTO l FROM "FinanceLine" WHERE "id"=NEW."lineId";
  IF NEW."amountTiyn"<>-l."amountTiyn" OR NOT EXISTS(SELECT 1 FROM "FinanceStatementAction" WHERE "id"=NEW."actionId" AND "statementId"=l."statementId" AND "kind"='CANCEL') THEN RAISE EXCEPTION 'Compensation mismatch' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='FinanceCreditReversal' THEN
  SELECT "amountTiyn" INTO amount FROM "FinanceCredit" WHERE "id"=NEW."creditId" FOR UPDATE;
  SELECT COALESCE(sum("amountTiyn"),0) INTO used FROM "FinanceAllocation" WHERE "creditId"=NEW."creditId";
  IF used<>0 OR amount IS DISTINCT FROM NEW."amountTiyn" THEN RAISE EXCEPTION 'Credit has been spent' USING ERRCODE='23514'; END IF;
 ELSIF TG_TABLE_NAME='FinanceLineSource' THEN
  IF NOT EXISTS(SELECT 1 FROM "FinanceLine" ln JOIN "TuitionEvent" e ON e."relationshipId"=ln."relationshipId" WHERE ln."id"=NEW."lineId" AND e."id"=NEW."eventId") THEN RAISE EXCEPTION 'Invalid calculation source' USING ERRCODE='23514'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER credit_source_guard BEFORE INSERT ON "FinanceCredit" FOR EACH ROW EXECUTE FUNCTION synyp_finance_source_guard();
CREATE TRIGGER receipt_source_guard BEFORE INSERT ON "FinanceReceipt" FOR EACH ROW EXECUTE FUNCTION synyp_finance_source_guard();
CREATE TRIGGER compensation_source_guard BEFORE INSERT ON "FinanceCompensation" FOR EACH ROW EXECUTE FUNCTION synyp_finance_source_guard();
CREATE TRIGGER reversal_source_guard BEFORE INSERT ON "FinanceCreditReversal" FOR EACH ROW EXECUTE FUNCTION synyp_finance_source_guard();
CREATE TRIGGER line_source_guard BEFORE INSERT ON "FinanceLineSource" FOR EACH ROW EXECUTE FUNCTION synyp_finance_source_guard();
