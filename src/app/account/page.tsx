import { pageUser } from "@/modules/auth/page-user";
import { AccountForm } from "@/components/account-form";
export default async function AccountPage() {
  const user = await pageUser();
  const roles = {
    PARENT: "Родитель",
    TEACHER: "Преподаватель",
    ADMIN: "Администратор",
  };
  return (
    <main id="main" className="mx-auto max-w-xl px-5 py-12">
      <h1 className="text-3xl font-bold">Мой профиль</h1>
      <p className="mt-3">
        {user.email} · {roles[user.role]}
      </p>
      <p className="text-sm text-muted-foreground">
        Email подтверждён. Тип аккаунта самостоятельно не меняется.
      </p>
      <AccountForm user={user} />
      {!user.phone && user.role !== "ADMIN" && (
        <p className="mt-5 rounded-xl bg-sun p-4 text-sun-ink">
          Добавьте свой контактный телефон: он нужен преподавателю для
          публикации группы, родителю — для подачи заявки. Номера детей
          указывать не нужно. Проверка по SMS не выполняется.
        </p>
      )}
    </main>
  );
}
