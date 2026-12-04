import { taxonomy } from "./taxonomy";
import { core } from "./core";
import { publicKk } from "./public";
import { account } from "./account";
import { content } from "./content";
import { api } from "./api";
import { teacher } from "./teacher";
import { seoKk } from "./seo";
import { admin, adminApi } from "./admin";

// Серверный словарь (docs/I18N.md): справочники и тексты серверных компонентов, API и
// картинок превью. Клиентский словарь — ./client.ts, сервер видит и его.
export const kk: Readonly<Record<string, string>> = {
  ...taxonomy,
  ...core,
  ...publicKk,
  ...account,
  ...content,
  ...api,
  ...teacher,
  ...seoKk,
  ...admin,
  ...adminApi,
};
