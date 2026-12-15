/** Server-owned Web presentation only; never conversation/context authority. */
export interface SidebarState {
  version: 1;
  revision: string;
  families: Array<{ id: string; pinned: boolean; archived: boolean; pinnedAt?: number; archivedAt?: number }>;
  /** Ordered canonical workspace paths; a missing name uses the native basename. */
  projects: Array<{ cwd: string; name?: string }>;
  /** Independent of the organisation revision and undo. Most recently read last. */
  reads?: SidebarReadReceipt[];
}

/** Navigation metadata only. Never pass a projectId as a cwd, trust grant or session target. */
export interface SessionLibraryCheckout {
  cwd: string;
  projectId: string;
  projectName: string;
  branch?: string;
  missing: boolean;
  sessions: Array<{ id: string; title?: string; familyId: string; running: boolean; createdAt?: number; activityAt?: number }>;
}

export interface SessionLibraryPage { checkouts: SessionLibraryCheckout[]; next?: number; savedProjectsUnavailable?: boolean }

export interface SidebarReadReceipt {
  sessionId: string;
  messageId: string;
  epoch: string;
  sequence: number;
}

export type SidebarChange =
  | { kind: 'families'; ids: string[]; pinned?: boolean; archived?: boolean }
  | { kind: 'project'; cwd: string; name: string | null }
  | { kind: 'move-project'; cwd: string; before: string | null };

export interface SidebarMutationResult {
  state: SidebarState;
  /** Short-lived, server-only snapshot; undo refuses any intervening revision. */
  undoToken?: string;
}
