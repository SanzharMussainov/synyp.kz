-- Null marks legacy ciphertext without a reliably attributable subject.
ALTER TABLE "OutboxMessage" ADD COLUMN "subjectId" text;
CREATE INDEX "OutboxMessage_subjectId_idx" ON "OutboxMessage"("subjectId");
