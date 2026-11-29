import { Sidebar } from "./sidebar";
import { BottomNav } from "./bottom-nav";
import { PendingSyncPill } from "@/components/pending-sync-pill";
import { useOptionalAuth } from "@/core/auth";

interface ResponsiveShellProps {
    children: React.ReactNode;
    user?: {
        name?: string | null;
        email?: string | null;
        image?: string | null;
    };
}

export function ResponsiveShell({ children, user }: ResponsiveShellProps) {
    const auth = useOptionalAuth()

    return (
        <div className="flex h-[calc(100vh-3.5rem)] w-full flex-col md:h-screen md:flex-row">
            {auth?.accountKey ? (
                <div className="pointer-events-none fixed right-3 top-16 z-40 md:bottom-20 md:left-4 md:right-auto md:top-auto">
                    <PendingSyncPill />
                </div>
            ) : null}
            <Sidebar user={user} />
            <main className="flex-1 overflow-y-auto pb-16 md:pb-0">
                {children}
            </main>
            <BottomNav />
        </div>
    );
}
