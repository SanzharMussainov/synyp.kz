import Link from "next/link";
export default function Forbidden() {
  return (
    <main id="main" className="mx-auto max-w-xl px-5 py-16">
      <h1 className="text-3xl font-bold">Доступ запрещён</h1>
      <p className="my-5">
        Этот раздел относится к другой роли: родителя, преподавателя или
        администратора. У аккаунта одна роль, сменить её нельзя. Проверьте в
        меню аккаунта, под кем вы вошли.
      </p>
      <p className="flex flex-wrap gap-5">
        <Link href="/account" className="text-primary-ink underline">
          В профиль
        </Link>
        <Link href="/help" className="text-primary-ink underline">
          Помощь
        </Link>
      </p>
    </main>
  );
}
