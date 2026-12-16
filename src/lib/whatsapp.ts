import { collection, addDoc, serverTimestamp } from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';
import {
  NEXT_BELT_MAP,
  type Student,
  type TrainingProgram,
  type FeeVoucher,
  type AttendanceRecord,
  type BeltPromotionTest,
  type MessageCategory,
  type DeliveryMode,
} from '../types/academy';

export function normalizeWhatsappNumber(rawPhone: string): string {
  const digits = rawPhone.replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('03') && digits.length === 11) {
    return '92' + digits.slice(1);
  }
  if (digits.startsWith('00')) {
    return digits.slice(2);
  }
  return digits;
}

export function buildWhatsappLink(phone: string, messageText: string): string {
  const normalized = normalizeWhatsappNumber(phone);
  return `https://wa.me/${normalized}?text=${encodeURIComponent(messageText)}`;
}

export function renderTemplatePlaceholders(
  template: string,
  ctx: {
    student?: Student | null;
    program?: TrainingProgram | null;
    voucher?: FeeVoucher | null;
    attendance?: AttendanceRecord | null;
  }
): string {
  const { student, program, voucher, attendance } = ctx;
  const replacements: Record<string, string> = {
    '{{studentName}}': student?.studentName || attendance?.studentName || voucher?.studentName || 'Athlete',
    '{{parentName}}': student?.parentName || attendance?.parentName || voucher?.parentName || 'Parent/Guardian',
    '{{rollNo}}': student?.rollNo || 'PWS-000',
    '{{belt}}': student?.beltRank || 'White Belt',
    '{{batch}}': program?.name || student?.programName || voucher?.programName || 'Main Batch',
    '{{trainingDays}}': program?.days || 'Mon / Wed / Fri',
    '{{trainingTime}}': program?.timeSlot || '5:00 PM - 6:30 PM',
    '{{programFocus}}': program?.curriculumFocus || 'Poomsae, Kyorugi Sparring & Conditioning',
    '{{coachName}}': program?.coachName || 'Head Coach',
    '{{matArea}}': program?.matArea || 'Main Dojang Mat',
    '{{voucherNo}}': voucher?.voucherNo || 'VCH-2026-12-001',
    '{{amount}}': voucher ? `PKR ${voucher.amount.toLocaleString()}` : student ? `PKR ${student.monthlyFee.toLocaleString()}` : 'PKR 3,500',
    '{{dueDate}}': voucher?.dueDate || '10th of Month',
    '{{billingMonth}}': voucher?.billingMonth || new Date().toISOString().slice(0, 7),
    '{{attendanceDate}}': attendance?.date || new Date().toISOString().slice(0, 10),
    '{{status}}': attendance?.status || voucher?.status || 'active',
  };

  let output = template;
  for (const [token, value] of Object.entries(replacements)) {
    output = output.split(token).join(value);
  }
  return output;
}

export async function logWhatsappMessage(params: {
  ownerId: string;
  studentId: string;
  recipientName: string;
  recipientPhone: string;
  direction: 'outbound' | 'inbound';
  category: MessageCategory;
  messageText: string;
  deliveryMode: DeliveryMode;
  status: 'sent' | 'queued' | 'replied' | 'failed';
}): Promise<void> {
  try {
    await addDoc(collection(db, 'messageLogs'), {
      ownerId: params.ownerId.slice(0, 128),
      studentId: (params.studentId || '').slice(0, 128),
      recipientName: params.recipientName.slice(0, 120),
      recipientPhone: params.recipientPhone.slice(0, 32),
      direction: params.direction,
      category: params.category,
      messageText: params.messageText.slice(0, 2000),
      deliveryMode: params.deliveryMode,
      status: params.status,
      createdAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, 'messageLogs');
  }
}

export async function sendViaServerOrFallback(
  to: string,
  message: string
): Promise<{ deliveredVia: 'cloud_api' | 'whatsapp_link'; waLink: string; error?: string }> {
  const fallbackUrl = buildWhatsappLink(to, message);
  try {
    const res = await fetch('/api/whatsapp/send', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ to, message }),
    });
    const data = await res.json();
    if (!res.ok) {
      return {
        deliveredVia: 'whatsapp_link',
        waLink: data.waLink || fallbackUrl,
        error: data.error,
      };
    }
    return {
      deliveredVia: data.deliveredVia === 'cloud_api' ? 'cloud_api' : 'whatsapp_link',
      waLink: data.waLink || fallbackUrl,
    };
  } catch {
    return {
      deliveredVia: 'whatsapp_link',
      waLink: fallbackUrl,
    };
  }
}

export function buildBeltReadinessMessage(params: {
  student: Student;
  test: BeltPromotionTest;
  presentCount: number;
  hasOverdueFee: boolean;
  customTemplate?: string;
}): string {
  const { student, test, presentCount, hasOverdueFee, customTemplate } = params;
  const targetBelt = NEXT_BELT_MAP[student.beltRank] || 'Next Rank';
  const feeNote = hasOverdueFee
    ? 'Kindly clear pending monthly fee dues before grading day.'
    : 'Monthly fee clearance verified.';

  if (customTemplate && customTemplate.trim()) {
    return customTemplate
      .split('{{parentName}}').join(student.parentName)
      .split('{{studentName}}').join(student.studentName)
      .split('{{rollNo}}').join(student.rollNo)
      .split('{{currentBelt}}').join(student.beltRank)
      .split('{{targetBelt}}').join(targetBelt)
      .split('{{testTitle}}').join(test.title)
      .split('{{testDate}}').join(test.testDate)
      .split('{{testTime}}').join(test.testTime)
      .split('{{venue}}').join(test.venue)
      .split('{{examiner}}').join(test.examinerName)
      .split('{{gradingFee}}').join(`PKR ${test.gradingFee.toLocaleString()}`)
      .split('{{attendanceCount}}').join(String(presentCount))
      .split('{{requirements}}').join(test.requirementsSummary)
      .split('{{feeNote}}').join(feeNote);
  }

  return `Assalam o Alaikum ${student.parentName}, Congratulations! ${student.studentName} (${student.rollNo}, ${student.beltRank}) is eligible and cleared for promotion testing to ${targetBelt} at Pak & World Strikers TKD Academy.\n\nTest: ${test.title}\nDate & Time: ${test.testDate} · ${test.testTime}\nVenue: ${test.venue}\nExaminer: ${test.examinerName}\nGrading Fee: PKR ${test.gradingFee.toLocaleString()}\nFocus: ${test.requirementsSummary}\n\nAttendance logged: ${presentCount} sessions. ${feeNote} Please arrive 20 mins early in clean white Dobok.`;
}
