"use client";
import { createContext, useContext, useState, type ReactNode } from "react";
import { usePathname } from "next/navigation";
import { StatusNotice } from "@/components/ui/status-badge";
type Notice = { path: string; message: string; error: boolean };
const Context = createContext<(notice: Notice) => void>(() => {});
export const useTeachingNotice = () => useContext(Context);
export function TeachingNotifications({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const path = usePathname();
  const [previousPath, setPreviousPath] = useState(path);
  if (previousPath !== path) {
    setPreviousPath(path);
    if (notice && notice.path !== path) setNotice(null);
  }
  return (
    <Context.Provider value={setNotice}>
      {notice?.path === path && (
        <StatusNotice
          tone={notice.error ? "danger" : "success"}
          onClose={() => setNotice(null)}
        >
          {notice.message}
        </StatusNotice>
      )}
      {children}
    </Context.Provider>
  );
}
