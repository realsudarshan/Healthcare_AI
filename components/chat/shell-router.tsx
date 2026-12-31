"use client";

import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { ActiveChatProvider } from "@/hooks/use-active-chat";
import { finishNavigation } from "@/lib/pending-navigation";
import { ChatShell } from "./shell";

function isOtherPage(pathname: string) {
  return pathname === "/patients" || pathname.startsWith("/patients/");
}

/**
 * Keeps the open chat mounted, but hidden, while another page is shown, so its
 * messages, a reply in progress and a voice call all carry on.
 */
export function ChatShellRouter() {
  const pathname = usePathname();
  const isHidden = isOtherPage(pathname);
  const [chatPath, setChatPath] = useState(isHidden ? null : pathname);

  if (!isHidden && chatPath !== pathname) {
    setChatPath(pathname);
  }

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs once the new page is showing
  useEffect(() => {
    finishNavigation();
  }, [pathname]);

  if (chatPath === null) {
    return null;
  }

  return (
    <ActiveChatProvider pathname={chatPath}>
      <ChatShell chatPath={chatPath} isHidden={isHidden} />
    </ActiveChatProvider>
  );
}
