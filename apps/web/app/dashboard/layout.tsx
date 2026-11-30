import { UserShell } from '@/components/dashboard/UserShell';
import { WorkspaceRemount } from '@/components/dashboard/WorkspaceRemount';

export default function DashboardLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Re-key the page on every business switch so each tab reloads for the
  // selected business (the sidebar/switcher stay mounted).
  return (
    <UserShell>
      <WorkspaceRemount>{children}</WorkspaceRemount>
    </UserShell>
  );
}
