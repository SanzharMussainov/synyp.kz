"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/i18n/client";

export function CopyButton({ text }: { text: string }) {
  const { t } = useI18n();
  const [message, setMessage] = useState("");
  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setMessage(t("Скопировано."));
    } catch {
      setMessage(t("Не удалось скопировать. Выделите текст вручную."));
    }
  }
  return (
    <span className="inline-flex flex-wrap items-center gap-2">
      <Button
        type="button"
        variant="outline"
        className="h-9 bg-card px-4 text-primary"
        onClick={copy}
      >
        {t("Скопировать")}
      </Button>
      <span role="status" className="text-xs text-muted-foreground">
        {message}
      </span>
    </span>
  );
}
