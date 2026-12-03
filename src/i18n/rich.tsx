import { Fragment, type ReactNode } from "react";

/**
 * Переведённая фраза с разметкой внутри: rich(t("Напишите на {email}."), { email: <a/> }).
 * Фраза переводится целиком (порядок слов в казахском другой), ссылки и выделения
 * встают на место {имя}. Без хуков — подходит и серверным, и клиентским компонентам.
 */
export function rich(text: string, parts: Record<string, ReactNode>) {
  return text
    .split(/\{(\w+)\}/)
    .map((piece, i) => (
      <Fragment key={i}>
        {i % 2 ? (parts[piece] ?? `{${piece}}`) : piece}
      </Fragment>
    ));
}
