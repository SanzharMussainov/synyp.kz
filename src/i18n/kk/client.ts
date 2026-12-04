import { publicClient } from "./public.client";
import { accountClient } from "./account.client";
import { teacherClient } from "./teacher.client";
import { adminClient } from "./admin.client";

// Клиентский словарь: только строки, которые клиентские компоненты пишут сами. Он
// попадает в браузер, поэтому сюда — ничего лишнего (docs/I18N.md).
export const kkClient: Readonly<Record<string, string>> = {
  ...publicClient,
  ...accountClient,
  ...teacherClient,
  ...adminClient,
};
