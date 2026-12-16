/**
 * Security Rules Test Specification (Dirty Dozen Adversarial Suite)
 * Run against Firebase Emulator Suite when testing locally.
 */
export interface AdversarialTestCase {
  id: string;
  name: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  expected: 'PERMISSION_DENIED';
  payload?: Record<string, unknown>;
}

export const DIRTY_DOZEN_TESTS: AdversarialTestCase[] = [
  {
    id: 'DD-01',
    name: 'Unauthenticated read on /students',
    collection: 'students',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-02',
    name: 'Cross-tenant list query on /students',
    collection: 'students',
    operation: 'list',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-03',
    name: 'Identity spoofing ownerId on /students create',
    collection: 'students',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'other-user-uid', studentName: 'Spoof' },
  },
  {
    id: 'DD-04',
    name: 'Self-assigned admin role on /users create',
    collection: 'users',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { role: 'admin' },
  },
  {
    id: 'DD-05',
    name: 'Shadow field injection on /students create',
    collection: 'students',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { isVerified: true },
  },
  {
    id: 'DD-06',
    name: 'Oversized 1.5KB document ID poisoning',
    collection: 'students',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
  },
  {
    id: 'DD-07',
    name: 'Orphaned student referencing non-existent programId',
    collection: 'students',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { programId: 'missing_program' },
  },
  {
    id: 'DD-08',
    name: 'Orphaned feeVoucher referencing foreign studentId',
    collection: 'feeVouchers',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { studentId: 'foreign_student' },
  },
  {
    id: 'DD-09',
    name: 'Client-forged createdAt timestamp instead of request.time',
    collection: 'trainingPrograms',
    operation: 'create',
    expected: 'PERMISSION_DENIED',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
  },
  {
    id: 'DD-10',
    name: 'Immutable ownerId tampering on update',
    collection: 'students',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { ownerId: 'attacker-uid' },
  },
  {
    id: 'DD-11',
    name: 'Updating terminal voided feeVoucher status',
    collection: 'feeVouchers',
    operation: 'update',
    expected: 'PERMISSION_DENIED',
    payload: { status: 'paid' },
  },
  {
    id: 'DD-12',
    name: 'Admin access attempt with email_verified=false',
    collection: 'students',
    operation: 'get',
    expected: 'PERMISSION_DENIED',
  },
];
