export type MessId = 'MESS_A' | 'MESS_B';
export type StudentStatus = 'ACTIVE' | 'REBATE' | 'SUSPENDED';
export type StaffRole = 'OCW_ADMIN' | 'VENDOR';

export interface StaffProfile {
  id: string;
  username: string;
  role: StaffRole;
  assignedMess: 'MESS_A' | 'MESS_B' | 'ALL';
}

export interface StudentProfile {
  id: string;
  rollNumber: string;
  name: string;
  collegeEmail: string;
  allottedMess: MessId;
  qrToken: string;
  photoUrl?: string | null;
  status: StudentStatus;
  isVerified: boolean;
}

export interface TodayMealItem {
  mealType: 'BREAKFAST' | 'LUNCH' | 'SNACKS' | 'DINNER';
  startTime: string;
  endTime: string;
  isActive: boolean;
  eaten: boolean;
  scannedAt: string | null;
}

export interface RosterValidationError {
  row: number;
  rollNumber: string;
  problem: string;
  howToFix: string;
}

export interface RosterPreviewResponse {
  batchId: string;
  fileName: string;
  uploadedAt: string;
  requiredColumnsFound: string[];
  totalRows: number;
  readyToCommit: number;
  errorCount: number;
  newStudentsCount: number;
  existingUpdatedCount: number;
  switchingMessCount: number;
  missingActiveCount: number;
  errors: RosterValidationError[];
}

export interface RosterCommitResponse {
  message: string;
  committedCount: number;
  createdCount: number;
  updatedCount: number;
  switchedMessCount: number;
  skippedErrorCount: number;
  invalidatedMissingCount?: number;
}

export interface VendorAccount {
  id: string;
  username: string;
  assignedMess: 'MESS_A' | 'MESS_B' | 'ALL';
  isActive: boolean;
  scansCount: number;
  auditCount: number;
  createdAt: string;
  updatedAt: string;
}
