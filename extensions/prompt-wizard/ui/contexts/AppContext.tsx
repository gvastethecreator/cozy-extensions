import React, { useEffect } from 'react';
import { adoptLibrarySettings } from '../store/settingsStore';
import { useWorkspaceStore } from '../store/workspaceStore';
import { useAppStore } from '../store';
import { navigateWizard, readWizardNavigation } from '../store/navigation';
import { onLibraryChanged, onOwnTrashWrite } from '../services/storage';

export { useAppStore };

export const AppProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const loadTrash = useWorkspaceStore((s) => s.loadTrash);
  const loadData = useWorkspaceStore((s) => s.loadData);
  const setIsHydrating = useWorkspaceStore((s) => s.setIsHydrating);
  const setIsLoading = useWorkspaceStore((s) => s.setIsLoading);

  useEffect(() => {
    void loadTrash();
    return onOwnTrashWrite(() => void loadTrash());
  }, [loadTrash]);

  useEffect(() => {
    let disposed = false;
    const initData = async () => {
      setIsHydrating(true);
      await loadData();
      if (disposed) return;
      navigateWizard(readWizardNavigation());
      setIsHydrating(false);
      setIsLoading(false);
    };
    void initData();

    // Another tab, an agent (MCP) or an erase changed the library: read it again. Own writes
    // never get here, so a save does not reload what this tab already shows.
    const unsubscribe = onLibraryChanged(() => {
      void loadData().then(() => {
        if (!disposed) navigateWizard(readWizardNavigation());
      });
      void loadTrash();
      void adoptLibrarySettings().catch(() => undefined);
    });
    return () => {
      disposed = true;
      unsubscribe();
    };
  }, [loadData, loadTrash, setIsHydrating, setIsLoading]);

  return children;
};
