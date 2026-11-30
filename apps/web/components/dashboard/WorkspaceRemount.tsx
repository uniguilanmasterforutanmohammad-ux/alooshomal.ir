'use client';

import { useEffect, useState } from 'react';

/**
 * Remounts its subtree whenever the active business changes in the header
 * switcher. The switcher only rewrites the `x-workspace-id` that every request
 * carries, so a page already mounted (dashboard, subscriptions, …) would keep
 * showing the previous business's data. Re-keying the subtree forces each page
 * to run its loaders again for the newly selected business — the same pattern
 * the business panel already uses, now applied to the whole dashboard.
 */
export function WorkspaceRemount({ children }: { children: React.ReactNode }) {
  const [generation, setGeneration] = useState(0);

  useEffect(() => {
    function onWorkspaceChanged() {
      setGeneration((value) => value + 1);
    }
    window.addEventListener('alooshomal:workspace-changed', onWorkspaceChanged);
    return () =>
      window.removeEventListener(
        'alooshomal:workspace-changed',
        onWorkspaceChanged,
      );
  }, []);

  return (
    <div key={generation} className="contents">
      {children}
    </div>
  );
}
