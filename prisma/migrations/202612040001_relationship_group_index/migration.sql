-- Index for the public catalog (load check of 4 December 2026, docs/STATUS.md).
-- Every public catalog query counts free seats per group with
--   SELECT COUNT(*) FROM "Enrollment" en JOIN "ParentGroupRelationship" rel ...
--   WHERE rel."groupId" = g."id"
-- (publicCte in src/modules/catalog/service.ts). The only index on
-- "ParentGroupRelationship" led with "parentId", so each group read the whole table.
-- With 3,000 groups and 15,000 parent-group relationships the home page query
-- (seoTaxonomies) took 6.1 s and the "free seats" filter 6.1 s; with this index
-- 0.17 s and 0.20 s. Under load the home, catalog and group pages answered 500.
-- Only an index: no data, rights or financial rules change.

CREATE INDEX "ParentGroupRelationship_groupId_idx" ON public."ParentGroupRelationship"("groupId");
