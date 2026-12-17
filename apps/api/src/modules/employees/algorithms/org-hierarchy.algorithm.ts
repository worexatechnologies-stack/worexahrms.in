import type { OrgNode } from '@hrms/shared-types';

export interface HierarchyEmployeeInput {
  id: string;
  name: string;
  designation?: string | null;
  reportingManager?: string | null;
}

/**
 * Pure DSA module for organizational hierarchy trees:
 * - O(n) Map indexing by employee ID and normalized name
 * - Iterative DFS cycle detection to prevent circular reporting chains
 * - BFS descendant traversal & ancestor chain resolution
 */
export function buildOrgHierarchyForest(
  employees: readonly HierarchyEmployeeInput[],
): {
  roots: OrgNode[];
  byId: Map<string, OrgNode>;
  cyclesDetected: string[];
} {
  const byId = new Map<string, OrgNode>();
  const nameToId = new Map<string, string>();
  const cyclesDetected: string[] = [];

  for (const emp of employees) {
    byId.set(emp.id, {
      employeeId: emp.id,
      name: emp.name,
      designation: emp.designation ?? null,
      managerId: null,
      children: [],
    });
    const normName = emp.name.trim().toLowerCase();
    if (normName && !nameToId.has(normName)) {
      nameToId.set(normName, emp.id);
    }
  }

  for (const emp of employees) {
    const rawMgr = emp.reportingManager?.trim();
    if (!rawMgr) continue;
    const managerId = byId.has(rawMgr) ? rawMgr : nameToId.get(rawMgr.toLowerCase()) ?? null;
    if (!managerId || managerId === emp.id) {
      if (managerId === emp.id) cyclesDetected.push(emp.id);
      continue;
    }

    if (wouldCreateCycle(emp.id, managerId, byId)) {
      cyclesDetected.push(emp.id);
      continue;
    }

    const node = byId.get(emp.id)!;
    node.managerId = managerId;
    byId.get(managerId)!.children.push(node);
  }

  const roots: OrgNode[] = [];
  for (const node of byId.values()) {
    if (!node.managerId) {
      roots.push(node);
    }
  }

  return { roots, byId, cyclesDetected };
}

export function wouldCreateCycle(
  employeeId: string,
  candidateManagerId: string,
  byId: Map<string, { managerId?: string | null }>,
): boolean {
  if (employeeId === candidateManagerId) return true;
  const visited = new Set<string>([employeeId]);
  let cursor: string | null | undefined = candidateManagerId;
  while (cursor) {
    if (visited.has(cursor)) return true;
    visited.add(cursor);
    cursor = byId.get(cursor)?.managerId;
  }
  return false;
}

export function getAncestorIds(
  employeeId: string,
  byId: Map<string, OrgNode>,
): string[] {
  const ancestors: string[] = [];
  const visited = new Set<string>([employeeId]);
  let cursor = byId.get(employeeId)?.managerId;
  while (cursor && !visited.has(cursor)) {
    ancestors.push(cursor);
    visited.add(cursor);
    cursor = byId.get(cursor)?.managerId;
  }
  return ancestors;
}

export function getDescendantIds(
  managerId: string,
  byId: Map<string, OrgNode>,
): string[] {
  const root = byId.get(managerId);
  if (!root) return [];
  const descendants: string[] = [];
  const queue: OrgNode[] = [...root.children];
  const visited = new Set<string>([managerId]);

  for (let i = 0; i < queue.length; i++) {
    const cur = queue[i];
    if (visited.has(cur.employeeId)) continue;
    visited.add(cur.employeeId);
    descendants.push(cur.employeeId);
    for (const child of cur.children) {
      queue.push(child);
    }
  }
  return descendants;
}
