# Security Specification: Pak & World Strikers TKD Academy

## 1. Data Invariants
1. **Strict Ownership**: Every operational record (`trainingPrograms`, `students`, `attendance`, `feeVouchers`, `reminderRules`, `messageLogs`) must belong to an authenticated academy owner (`ownerId == request.auth.uid`), with verified-email admin override (`mehrajaslam57@gmail.com` or `/admins/{uid}`).
2. **PII Isolation**: User email and WhatsApp business phone live in `/users/{userId}/private/{docId}` (`isOwner(userId)` only). Student/parent WhatsApp numbers in `/students`, `/attendance`, and `/feeVouchers` are strictly gated to `resource.data.ownerId == request.auth.uid || isAdmin()`.
3. **Referential Integrity**: Every `student` create verifies the referenced `trainingPrograms/{programId}` exists and belongs to the same `ownerId`. Every `attendance` and `feeVoucher` create verifies the referenced `students/{studentId}` exists and belongs to the same `ownerId`.
4. **Immutable Ownership & Timestamps**: `ownerId` and `createdAt` can never change after creation; `createdAt` and `updatedAt` must equal `request.time`.
5. **Terminal State Locking**: Once a `feeVoucher` transitions to `voided`, non-admin updates are blocked. `messageLogs` are append-only (updates disallowed).
6. **Anti-Shadow-Field & Size Guards**: Every document uses `keys().hasAll(...)` and `keys().hasOnly(...)`, every string checks `.size()`, and every document ID matches `^[a-zA-Z0-9_\-]+$`.

## 2. The "Dirty Dozen" Payloads (Expected: PERMISSION_DENIED)
1. **Unauthenticated Student Read**: `get(/students/stu1)` without auth.
2. **Cross-Tenant List Scraping**: `list(/students)` without `where('ownerId', '==', uid)` or querying another owner's `students`.
3. **Identity Spoofing on Create**: Creating `/students/stu1` with `ownerId: "victim_uid"`.
4. **Self-Assigned Admin Role**: Creating `/users/{uid}` with `role: "admin"` when not verified admin.
5. **Shadow / Ghost Field Injection**: Creating `/students/stu1` with an extra field `isScholarship: true`.
6. **ID Poisoning (1.5KB Document ID)**: Creating `/students/${"a".repeat(1500)}`.
7. **Orphaned Student Write**: Creating `/students/stu1` referencing a non-existent `programId`.
8. **Cross-Tenant Parent Reference**: Creating `/feeVouchers/v1` referencing a `studentId` owned by another user.
9. **Client-Forged Timestamp**: Creating `/trainingPrograms/p1` with a past `createdAt` instead of `request.time`.
10. **Immutable Field Tampering**: Updating `/students/stu1` to change `ownerId` or `createdAt`.
11. **Terminal Voided Voucher Tampering**: Non-admin updating a `voided` `/feeVouchers/v1` back to `paid`.
12. **PII Leak via Unverified Email**: Attempting admin access with `email: "mehrajaslam57@gmail.com"` and `email_verified: false`.
