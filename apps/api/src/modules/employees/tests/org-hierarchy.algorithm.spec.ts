import {
  buildOrgHierarchyForest,
  getAncestorIds,
  getDescendantIds,
  wouldCreateCycle,
} from '../algorithms/org-hierarchy.algorithm';

describe('org-hierarchy.algorithm', () => {
  it('builds a multi-level hierarchy tree and resolves ancestors & descendants in O(n)', () => {
    const employees = [
      { id: '1', name: 'Alice CEO', designation: 'CEO', reportingManager: null },
      { id: '2', name: 'Bob VP', designation: 'VP Eng', reportingManager: 'Alice CEO' },
      { id: '3', name: 'Carol Lead', designation: 'Tech Lead', reportingManager: '2' },
      { id: '4', name: 'Dave Dev', designation: 'SDE', reportingManager: 'Carol Lead' },
    ];

    const { roots, byId, cyclesDetected } = buildOrgHierarchyForest(employees);

    expect(cyclesDetected).toHaveLength(0);
    expect(roots).toHaveLength(1);
    expect(roots[0].employeeId).toBe('1');
    expect(getAncestorIds('4', byId)).toEqual(['3', '2', '1']);
    expect(getDescendantIds('1', byId)).toEqual(['2', '3', '4']);
  });

  it('prevents self-reporting and multi-hop circular reporting graphs', () => {
    const employees = [
      { id: 'a', name: 'Emp A', reportingManager: 'c' },
      { id: 'b', name: 'Emp B', reportingManager: 'a' },
      { id: 'c', name: 'Emp C', reportingManager: 'b' },
      { id: 'self', name: 'Self Loop', reportingManager: 'Self Loop' },
    ];

    const { byId, cyclesDetected } = buildOrgHierarchyForest(employees);

    expect(cyclesDetected).toContain('c');
    expect(cyclesDetected).toContain('self');
    expect(wouldCreateCycle('a', 'b', byId)).toBe(true);
  });

  it('handles empty datasets cleanly', () => {
    const { roots, byId, cyclesDetected } = buildOrgHierarchyForest([]);
    expect(roots).toEqual([]);
    expect(byId.size).toBe(0);
    expect(cyclesDetected).toEqual([]);
  });
});
