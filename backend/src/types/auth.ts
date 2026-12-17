export type StaffRoleType = 'OCW_ADMIN' | 'VENDOR';
export type AssignedMessType = 'MESS_A' | 'MESS_B' | 'ALL';

export interface StaffJwtPayload {
  sub: string;
  username: string;
  role: StaffRoleType;
  assignedMess: AssignedMessType;
  type: 'STAFF';
}

export interface StudentJwtPayload {
  sub: string;
  rollNumber: string;
  type: 'STUDENT';
}

declare global {
  namespace Express {
    interface Request {
      staff?: StaffJwtPayload;
      student?: StudentJwtPayload;
    }
  }
}
