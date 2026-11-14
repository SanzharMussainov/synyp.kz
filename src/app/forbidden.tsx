import Link from "next/link";
export default function Forbidden() {
  return (
    <main id="main" className="mx-auto max-w-xl px-5 py-16">
      <h1 className="text-3xl font-bold">Доступ запрещён</h1>
      <p className="my-5">Для этого раздела нужна другая роль.</p>
      <Link href="/account" className="text-primary-ink underline">
        В профиль
      </Link>
    </main>
  );
}
