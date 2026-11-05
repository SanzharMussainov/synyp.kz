-- No personal data leaves PostgreSQL. Compare within the same PostgreSQL major.
\set ON_ERROR_STOP on
\pset tuples_only on
\pset format unaligned
BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY;
SET LOCAL TIME ZONE 'UTC';
SELECT format('SELECT %L || ''|'' || count(*) || ''|'' || encode(sha256(convert_to(coalesce(string_agg(h,'''' ORDER BY h COLLATE "C"),''''),''UTF8'')),''hex'') FROM (SELECT encode(sha256(convert_to(to_jsonb(t)::text,''UTF8'')),''hex'') h FROM public.%I t) x', relname,relname)
FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r' AND (relname IN ('User','Group','Application','ParentGroupRelationship','Enrollment') OR relname LIKE 'Finance%' OR relname LIKE 'Tuition%') ORDER BY relname COLLATE "C"
\gexec
COMMIT;
