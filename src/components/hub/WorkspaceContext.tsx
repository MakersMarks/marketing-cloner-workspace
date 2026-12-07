"use client";

import { createContext, useContext, type ReactNode } from "react";
import type { Workspace } from "@/lib/types";

const WorkspaceContext = createContext<Workspace[]>([]);

export function WorkspaceProvider({
  workspaces,
  children,
}: {
  workspaces: Workspace[];
  children: ReactNode;
}) {
  return <WorkspaceContext.Provider value={workspaces}>{children}</WorkspaceContext.Provider>;
}

export function useWorkspaces(): Workspace[] {
  return useContext(WorkspaceContext);
}

export function useWorkspace(id: string | null | undefined): Workspace | undefined {
  const workspaces = useWorkspaces();
  return workspaces.find((workspace) => workspace.id === id);
}
