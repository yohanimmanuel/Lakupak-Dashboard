"use client";
import React from "react";
import { SessionProvider } from "next-auth/react";
import { usePathname } from "next/navigation";
import { AuthSync } from "@/components/AuthSync";
import { SessionWarningModal } from "@/components/SessionWarningModal";
import { SuspendedAccountModal } from "@/components/SuspendedAccountModal";
import AppSessionTracker from "@/components/AppSessionTracker";

function DashboardOnlyOverlays() {
  const pathname = usePathname() ?? "";
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  if (isAdmin) return null;
  return (
    <>
      <AuthSync />
      <SessionWarningModal />
      <SuspendedAccountModal />
    </>
  );
}

export function Providers({ children }: { children: React.ReactNode }) {
  const pathname = usePathname() ?? "";
  const isAdmin = pathname === "/admin" || pathname.startsWith("/admin/");
  return (
    <SessionProvider
      refetchInterval={isAdmin ? 0 : 300} // 5 minutes on dashboard; admin does not poll
      refetchOnWindowFocus={false} // Disable automatic refetch on window focus to reduce requests
    >
      <DashboardOnlyOverlays />
      {/* Record dashboard web session durations for platform analytics. */}
      {isAdmin ? null : <AppSessionTracker />}
      {children}
    </SessionProvider>
  );
}

