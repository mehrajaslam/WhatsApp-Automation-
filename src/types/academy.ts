import type { Timestamp } from 'firebase/firestore';

export type BeltRank =
  | 'White Belt'
  | 'Yellow Belt'
  | 'Green Belt'
  | 'Blue Belt'
  | 'Red Belt'
  | 'Red-Black Poom'
  | 'Black Belt 1st Dan'
  | 'Black Belt 2nd Dan'
  | 'Black Belt 3rd Dan';

export const BELT_RANKS: BeltRank[] = [
  'White Belt',
  'Yellow Belt',
  'Green Belt',
  'Blue Belt',
  'Red Belt',
  'Red-Black Poom',
  'Black Belt 1st Dan',
  'Black Belt 2nd Dan',
  'Black Belt 3rd Dan',
];

export const NEXT_BELT_MAP: Record<string, string> = {
  'White Belt': 'Yellow Belt',
  'Yellow Belt': 'Green Belt',
  'Green Belt': 'Blue Belt',
  'Blue Belt': 'Red Belt',
  'Red Belt': 'Red-Black Poom',
  'Red-Black Poom': 'Black Belt 1st Dan',
  'Black Belt 1st Dan': 'Black Belt 2nd Dan',
  'Black Belt 2nd Dan': 'Black Belt 3rd Dan',
  'Black Belt 3rd Dan': 'Black Belt 4th Dan',
};

export type StudentStatus = 'active' | 'paused' | 'graduated';
export type ProgramStatus = 'active' | 'archived';
export type AttendanceStatus = 'present' | 'absent' | 'late' | 'excused';
export type VoucherStatus = 'pending' | 'paid' | 'overdue' | 'voided';
export type BeltTestStatus = 'scheduled' | 'completed' | 'cancelled';
export type CandidateReadinessStatus =
  | 'ready'
  | 'needs_practice'
  | 'deferred'
  | 'promoted';
export type ReminderCategory =
  | 'training_time'
  | 'fee_voucher'
  | 'attendance_alert'
  | 'program_update'
  | 'belt_test'
  | 'custom';
export type TargetAudience = 'parents' | 'athletes' | 'both';
export type MessageDirection = 'outbound' | 'inbound';
export type MessageCategory =
  | 'training_time'
  | 'fee_voucher'
  | 'attendance_alert'
  | 'auto_reply'
  | 'belt_test'
  | 'custom';
export type DeliveryMode = 'whatsapp_link' | 'cloud_api' | 'simulator';
export type MessageStatus = 'sent' | 'queued' | 'replied' | 'failed';

export interface TrainingProgram {
  id: string;
  ownerId: string;
  name: string;
  ageGroup: string;
  beltLevels: string;
  days: string;
  timeSlot: string;
  coachName: string;
  matArea: string;
  curriculumFocus: string;
  status: ProgramStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface Student {
  id: string;
  ownerId: string;
  rollNo: string;
  studentName: string;
  parentName: string;
  parentWhatsapp: string;
  athleteWhatsapp: string;
  beltRank: string;
  programId: string;
  programName: string;
  monthlyFee: number;
  status: StudentStatus;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface AttendanceRecord {
  id: string;
  ownerId: string;
  studentId: string;
  studentName: string;
  parentName: string;
  parentWhatsapp: string;
  programId: string;
  programName: string;
  date: string; // YYYY-MM-DD
  status: AttendanceStatus;
  notifiedWhatsapp: boolean;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface FeeVoucher {
  id: string;
  ownerId: string;
  voucherNo: string;
  studentId: string;
  studentName: string;
  parentName: string;
  parentWhatsapp: string;
  programName: string;
  billingMonth: string; // YYYY-MM
  amount: number;
  dueDate: string; // YYYY-MM-DD
  status: VoucherStatus;
  paymentMethod: string;
  paidDate: string;
  reminderSentCount: number;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface ReminderRule {
  id: string;
  ownerId: string;
  title: string;
  category: ReminderCategory;
  triggerTiming: string;
  targetAudience: TargetAudience;
  templateText: string;
  isEnabled: boolean;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface MessageLog {
  id: string;
  ownerId: string;
  studentId: string;
  recipientName: string;
  recipientPhone: string;
  direction: MessageDirection;
  category: MessageCategory;
  messageText: string;
  deliveryMode: DeliveryMode;
  status: MessageStatus;
  createdAt?: Timestamp;
}

export interface BeltPromotionTest {
  id: string;
  ownerId: string;
  title: string;
  testDate: string; // YYYY-MM-DD
  testTime: string;
  venue: string;
  examinerName: string;
  eligibleBelts: string[];
  gradingFee: number;
  minAttendanceRequired: number;
  requirementsSummary: string;
  status: BeltTestStatus;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export interface BeltTestCandidate {
  id: string;
  ownerId: string;
  testId: string;
  studentId: string;
  studentName: string;
  currentBelt: string;
  targetBelt: string;
  readinessStatus: CandidateReadinessStatus;
  notifiedWhatsapp: boolean;
  coachNotes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type AcademyFormCategory =
  | 'admission'
  | 'belt_test_consent'
  | 'medical_waiver'
  | 'parent_feedback'
  | 'custom';

export interface AcademyForm {
  id: string;
  ownerId: string;
  formId: string;
  title: string;
  category: AcademyFormCategory;
  responderUri: string;
  linkedProgramId: string;
  linkedProgramName: string;
  notes: string;
  createdAt?: Timestamp;
  updatedAt?: Timestamp;
}

export type ActiveTab =
  | 'overview'
  | 'students'
  | 'attendance'
  | 'vouchers'
  | 'programs'
  | 'beltTests'
  | 'forms'
  | 'whatsapp';
