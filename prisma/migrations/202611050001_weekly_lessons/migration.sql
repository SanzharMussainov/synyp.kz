BEGIN;
CREATE TYPE "CommissionTariff" AS ENUM ('LEGACY_THREE_MONTH_PERCENT','ONE_WEEK_LESSON_VALUE');
ALTER TABLE "ParentGroupRelationship"
 ADD COLUMN "tariff" "CommissionTariff" NOT NULL DEFAULT 'LEGACY_THREE_MONTH_PERCENT',
 ADD COLUMN "agreedLessonTiyn" bigint CHECK ("agreedLessonTiyn">0),
 ADD COLUMN "agreedTimezone" text,
 ADD COLUMN "termsAppliedAt" timestamptz(3),
 ADD COLUMN "currency" varchar(3) NOT NULL DEFAULT 'KZT' CHECK ("currency"='KZT'),
 ADD COLUMN "weekStart" date;
ALTER TABLE "ParentGroupRelationship" ALTER COLUMN "tariff" SET DEFAULT 'ONE_WEEK_LESSON_VALUE';
ALTER TABLE "GroupRevision" ADD COLUMN "lessonPriceTiyn" bigint CHECK ("lessonPriceTiyn">0);
CREATE TABLE "CommissionLesson" (
 id text PRIMARY KEY,
 "relationshipId" text NOT NULL,
 "enrollmentId" text NOT NULL,
 "localDate" date NOT NULL,
 "startMinute" integer NOT NULL CHECK ("startMinute" BETWEEN 0 AND 1439),
 "priceTiyn" bigint NOT NULL CHECK ("priceTiyn">0),
 conducted boolean NOT NULL,
 "priceSource" text NOT NULL CHECK ("priceSource" IN ('ENROLLMENT_TERMS','AGREED_OVERRIDE')),
 "createdAt" timestamptz(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY ("enrollmentId","relationshipId") REFERENCES "Enrollment"(id,"relationshipId") ON DELETE RESTRICT,
 UNIQUE ("relationshipId","localDate","startMinute"),
 UNIQUE (id,"relationshipId","enrollmentId")
);
ALTER TABLE "TuitionEvent" ADD COLUMN "lessonId" text,
 ADD FOREIGN KEY ("lessonId","relationshipId","enrollmentId") REFERENCES "CommissionLesson"(id,"relationshipId","enrollmentId") ON DELETE RESTRICT;
CREATE UNIQUE INDEX "lesson_payment_once" ON "TuitionEvent" ("lessonId") WHERE kind='PAYMENT' AND "lessonId" IS NOT NULL;
CREATE TRIGGER immutable_commission_lesson BEFORE UPDATE OR DELETE ON "CommissionLesson" FOR EACH ROW EXECUTE FUNCTION synyp_finance_immutable();
ALTER TABLE "FinanceLine" ADD COLUMN "tariff" "CommissionTariff" NOT NULL DEFAULT 'LEGACY_THREE_MONTH_PERCENT';
COMMIT;
