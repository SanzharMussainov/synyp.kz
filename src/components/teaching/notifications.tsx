"use client";
import {
  createContext,
  useContext,
  useState,
  useRef,
  useEffect,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { StatusNotice } from "@/components/ui/status-badge";
type Notice = { path: string; message: string; error: boolean };
const Context = createContext<(notice: Notice) => void>(() => {});
export const useTeachingNotice = () => useContext(Context);
export function TeachingNotifications({ children }: { children: ReactNode }) {
  const [notice, setNotice] = useState<Notice | null>(null);
  const path = usePathname();
  const noticeRoot = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (notice?.path === path)
      noticeRoot.current?.scrollIntoView({ block: "nearest" });
  }, [notice, path]);
  const [previousPath, setPreviousPath] = useState(path);
  if (previousPath !== path) {
    setPreviousPath(path);
    if (notice && notice.path !== path) setNotice(null);
  }
  return (
    <Context.Provider value={setNotice}>
      <div ref={noticeRoot}>
        {notice?.path === path && (
          <StatusNotice
            tone={notice.error ? "danger" : "success"}
            onClose={() => setNotice(null)}
          >
            {notice.message}
          </StatusNotice>
        )}
      </div>
      {children}
    </Context.Provider>
  );
}
