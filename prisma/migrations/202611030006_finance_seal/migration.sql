-- A statement and its calculation sources can only be assembled in the issuing
-- transaction. Append-only updates alone would not prevent adding extra lines.
CREATE FUNCTION synyp_finance_seal() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE creating_xid text;
BEGIN
 IF TG_TABLE_NAME='FinanceLine' THEN
  SELECT xmin::text INTO creating_xid FROM "FinanceStatement" WHERE "id"=NEW."statementId";
 ELSE
  SELECT xmin::text INTO creating_xid FROM "FinanceLine" WHERE "id"=NEW."lineId";
 END IF;
 IF creating_xid IS DISTINCT FROM mod(txid_current(),4294967296)::text THEN
  RAISE EXCEPTION 'Issued statement is sealed' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER statement_seal BEFORE INSERT ON "FinanceLine" FOR EACH ROW EXECUTE FUNCTION synyp_finance_seal();
CREATE TRIGGER source_seal BEFORE INSERT ON "FinanceLineSource" FOR EACH ROW EXECUTE FUNCTION synyp_finance_seal();
