import Link from "next/link";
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
      <Link href="/" className="text-primary-ink underline">
        На главную
      </Link>
      <h1 className="mt-6 text-3xl font-bold">Мой профиль</h1>
      <p className="mt-3">
        {user.email} · {roles[user.role]}
      </p>
      <p className="text-sm text-muted-foreground">
        Email подтверждён. Тип аккаунта самостоятельно не меняется.
      </p>
      <nav className="mt-4 text-primary-ink underline">
        <Link
          href={
            user.role === "ADMIN"
              ? "/admin"
              : user.role === "TEACHER"
                ? "/teacher"
                : "/parent"
          }
        >
          {user.role === "TEACHER"
            ? "Мои группы — создать и опубликовать занятия"
            : user.role === "PARENT"
              ? "Мои заявки и занятия"
              : "Открыть админ-панель"}
        </Link>
      </nav>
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
