export const EMPLOYEE_REPOSITORY = Symbol('EMPLOYEE_REPOSITORY');

export interface IEmployeeRepository {
  findHierarchyProjection(companyId: string): Promise<
    Array<{
      id: string;
      name: string;
      designation: string | null;
      reportingManager: string | null;
    }>
  >;
}
