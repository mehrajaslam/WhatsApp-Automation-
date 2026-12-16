import {
  collection,
  doc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from './firebase';

export async function seedAcademySampleData(ownerId: string): Promise<void> {
  const today = new Date().toISOString().slice(0, 10);
  const currentMonth = today.slice(0, 7);
  const dueDate = `${currentMonth}-10`;

  // Batch 1: Training Programs (must commit before students reference programId)
  const programs = [
    {
      id: `prog_tigers_${ownerId.slice(0, 8)}`,
      name: 'Pak Tigers Fundamentals',
      ageGroup: 'Ages 5 - 9',
      beltLevels: 'White to Green Belt',
      days: 'Mon / Wed / Fri',
      timeSlot: '4:30 PM - 5:30 PM',
      coachName: 'Master Mehraj Aslam',
      matArea: 'Mat A (Junior Hall)',
      curriculumFocus: 'Basic stances, Taegeuk 1-3 Poomsae, agility footwork, discipline & balance drills.',
      status: 'active',
    },
    {
      id: `prog_cadets_${ownerId.slice(0, 8)}`,
      name: 'Junior Cadets Kyorugi',
      ageGroup: 'Ages 10 - 14',
      beltLevels: 'Yellow to Red Belt',
      days: 'Mon / Wed / Fri',
      timeSlot: '5:45 PM - 7:00 PM',
      coachName: 'Coach Bilal Khan',
      matArea: 'Mat B (Sparring Ring)',
      curriculumFocus: 'Electronic hogus & head-kick combinations, counter-attack timing, Taegeuk 4-7.',
      status: 'active',
    },
    {
      id: `prog_strikers_${ownerId.slice(0, 8)}`,
      name: 'World Strikers Elite Squad',
      ageGroup: 'Ages 15+ & Black Belts',
      beltLevels: 'Red-Black Poom & Dan Black Belts',
      days: 'Tue / Thu / Sat',
      timeSlot: '6:30 PM - 8:15 PM',
      coachName: 'Master Mehraj Aslam',
      matArea: 'Main Championship Arena',
      curriculumFocus: 'National & World Taekwondo competition sparring, Koryo/Keumgang Poomsae, plyometrics.',
      status: 'active',
    },
    {
      id: `prog_weekend_${ownerId.slice(0, 8)}`,
      name: 'Weekend Self-Defense & Poomsae',
      ageGroup: 'All Ages',
      beltLevels: 'All Belt Ranks',
      days: 'Sat / Sun',
      timeSlot: '10:00 AM - 11:30 AM',
      coachName: 'Coach Ayesha Siddiqui',
      matArea: 'Mat A (Junior Hall)',
      curriculumFocus: 'Belt grading preparation, board breaking technique, flexibility & self-defense.',
      status: 'active',
    },
  ];

  try {
    const batch1 = writeBatch(db);
    for (const prog of programs) {
      batch1.set(doc(db, 'trainingPrograms', prog.id), {
        ownerId,
        name: prog.name,
        ageGroup: prog.ageGroup,
        beltLevels: prog.beltLevels,
        days: prog.days,
        timeSlot: prog.timeSlot,
        coachName: prog.coachName,
        matArea: prog.matArea,
        curriculumFocus: prog.curriculumFocus,
        status: prog.status,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch1.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'trainingPrograms');
  }

  // Batch 2: Students (must commit before attendance and feeVouchers reference studentId)
  const students = [
    {
      id: `stu_001_${ownerId.slice(0, 8)}`,
      rollNo: 'PWS-001',
      studentName: 'Hamza Tariq',
      parentName: 'Tariq Mahmood',
      parentWhatsapp: '+923001234501',
      athleteWhatsapp: '',
      beltRank: 'Green Belt',
      programId: programs[0].id,
      programName: programs[0].name,
      monthlyFee: 3500,
      status: 'active',
      notes: 'Preparing for Blue Belt grading next month.',
    },
    {
      id: `stu_002_${ownerId.slice(0, 8)}`,
      rollNo: 'PWS-002',
      studentName: 'Zainab Fatima',
      parentName: 'Imran Qureshi',
      parentWhatsapp: '+923214567802',
      athleteWhatsapp: '+923214567899',
      beltRank: 'Blue Belt',
      programId: programs[1].id,
      programName: programs[1].name,
      monthlyFee: 4500,
      status: 'active',
      notes: 'Strong roundhouse & spinning hook kick.',
    },
    {
      id: `stu_003_${ownerId.slice(0, 8)}`,
      rollNo: 'PWS-003',
      studentName: 'Saadullah Afridi',
      parentName: 'Kamran Afridi',
      parentWhatsapp: '+923339876503',
      athleteWhatsapp: '+923339876544',
      beltRank: 'Black Belt 1st Dan',
      programId: programs[2].id,
      programName: programs[2].name,
      monthlyFee: 5500,
      status: 'active',
      notes: 'Provincial Junior Gold Medalist - 59kg division.',
    },
    {
      id: `stu_004_${ownerId.slice(0, 8)}`,
      rollNo: 'PWS-004',
      studentName: 'Ayan Raza',
      parentName: 'Saima Raza',
      parentWhatsapp: '+923451122304',
      athleteWhatsapp: '',
      beltRank: 'Yellow Belt',
      programId: programs[0].id,
      programName: programs[0].name,
      monthlyFee: 3500,
      status: 'active',
      notes: 'Needs extra balance practice on front snap kicks.',
    },
    {
      id: `stu_005_${ownerId.slice(0, 8)}`,
      rollNo: 'PWS-005',
      studentName: 'Hira Nawaz',
      parentName: 'Muhammad Nawaz',
      parentWhatsapp: '+923127788905',
      athleteWhatsapp: '+923127788955',
      beltRank: 'Red Belt',
      programId: programs[1].id,
      programName: programs[1].name,
      monthlyFee: 4500,
      status: 'active',
      notes: 'High attendance streak, targeting Black Poom test.',
    },
    {
      id: `stu_006_${ownerId.slice(0, 8)}`,
      rollNo: 'PWS-006',
      studentName: 'Usman Farooq',
      parentName: 'Farooq Ahmed',
      parentWhatsapp: '+923015544306',
      athleteWhatsapp: '+923015544366',
      beltRank: 'Black Belt 2nd Dan',
      programId: programs[2].id,
      programName: programs[2].name,
      monthlyFee: 5500,
      status: 'active',
      notes: 'National Open Championship team captain.',
    },
  ];

  try {
    const batch2 = writeBatch(db);
    for (const stu of students) {
      batch2.set(doc(db, 'students', stu.id), {
        ownerId,
        rollNo: stu.rollNo,
        studentName: stu.studentName,
        parentName: stu.parentName,
        parentWhatsapp: stu.parentWhatsapp,
        athleteWhatsapp: stu.athleteWhatsapp,
        beltRank: stu.beltRank,
        programId: stu.programId,
        programName: stu.programName,
        monthlyFee: stu.monthlyFee,
        status: stu.status,
        notes: stu.notes,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch2.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'students');
  }

  // Batch 3: Today's Attendance, Monthly Fee Vouchers, and Custom Reminder Rules
  const attendanceStatuses: Array<'present' | 'absent' | 'late'> = [
    'present',
    'present',
    'present',
    'absent',
    'late',
    'present',
  ];

  const voucherStatuses: Array<'paid' | 'pending' | 'overdue'> = [
    'pending',
    'paid',
    'paid',
    'overdue',
    'pending',
    'paid',
  ];

  const reminderTemplates = [
    {
      title: 'Training Time Reminder (2 Hours Before)',
      category: 'training_time',
      triggerTiming: '2 hours before scheduled batch time',
      targetAudience: 'both',
      templateText:
        'Assalam o Alaikum {{parentName}}, gentle reminder from Pak & World Strikers TKD Academy: {{studentName}} ({{belt}}) has {{batch}} training today at {{trainingTime}} ({{trainingDays}}). Today focus: {{programFocus}}. Please arrive 10 mins early in full Dobok.',
      isEnabled: true,
    },
    {
      title: 'Monthly Fee Voucher Dispatch',
      category: 'fee_voucher',
      triggerTiming: '1st of every month at 10:00 AM',
      targetAudience: 'parents',
      templateText:
        'Assalam o Alaikum {{parentName}}, Fee Voucher {{voucherNo}} for {{studentName}} ({{rollNo}} - {{batch}}) for {{billingMonth}} has been issued. Amount: {{amount}}. Due Date: {{dueDate}}. Kindly share screenshot after JazzCash / EasyPaisa / Bank transfer. Pak & World Strikers TKD Academy.',
      isEnabled: true,
    },
    {
      title: 'Absentee Parent Alert',
      category: 'attendance_alert',
      triggerTiming: '15 minutes after roll call closes',
      targetAudience: 'parents',
      templateText:
        'Assalam o Alaikum {{parentName}}, {{studentName}} was marked {{status}} for today ({{attendanceDate}}) in {{batch}} at Pak & World Strikers TKD Academy. Please inform us if unwell; next session is {{trainingDays}} at {{trainingTime}}.',
      isEnabled: true,
    },
    {
      title: 'Overdue Fee Follow-Up',
      category: 'fee_voucher',
      triggerTiming: '3 days after due date',
      targetAudience: 'parents',
      templateText:
        'Respected {{parentName}}, kindly note that Fee Voucher {{voucherNo}} ({{amount}}) for {{studentName}} had a due date of {{dueDate}} and is currently overdue. Please clear dues at the dojang desk or online to keep training uninterrupted. Pak & World Strikers TKD Academy.',
      isEnabled: true,
    },
  ];

  try {
    const batch3 = writeBatch(db);

    students.forEach((stu, idx) => {
      const attId = `${today}_${stu.id}`;
      batch3.set(doc(db, 'attendance', attId), {
        ownerId,
        studentId: stu.id,
        studentName: stu.studentName,
        parentName: stu.parentName,
        parentWhatsapp: stu.parentWhatsapp,
        programId: stu.programId,
        programName: stu.programName,
        date: today,
        status: attendanceStatuses[idx],
        notifiedWhatsapp: false,
        notes: attendanceStatuses[idx] === 'absent' ? 'Parent alert pending' : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const vchNo = `VCH-${currentMonth.replace('-', '')}-${String(idx + 1).padStart(3, '0')}`;
      const vchId = `${currentMonth}_${stu.id}`;
      const vStatus = voucherStatuses[idx];
      batch3.set(doc(db, 'feeVouchers', vchId), {
        ownerId,
        voucherNo: vchNo,
        studentId: stu.id,
        studentName: stu.studentName,
        parentName: stu.parentName,
        parentWhatsapp: stu.parentWhatsapp,
        programName: stu.programName,
        billingMonth: currentMonth,
        amount: stu.monthlyFee,
        dueDate,
        status: vStatus,
        paymentMethod: vStatus === 'paid' ? 'JazzCash' : '',
        paidDate: vStatus === 'paid' ? today : '',
        reminderSentCount: vStatus === 'overdue' ? 1 : 0,
        notes: vStatus === 'overdue' ? 'Follow-up reminder queued' : '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    reminderTemplates.forEach((rule) => {
      const ruleRef = doc(collection(db, 'reminderRules'));
      batch3.set(ruleRef, {
        ownerId,
        title: rule.title,
        category: rule.category,
        triggerTiming: rule.triggerTiming,
        targetAudience: rule.targetAudience,
        templateText: rule.templateText,
        isEnabled: rule.isEnabled,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });

    const testDate = new Date(Date.now() + 14 * 86400000).toISOString().slice(0, 10);
    batch3.set(doc(db, 'beltTests', `grading_${ownerId.slice(0, 8)}`), {
      ownerId,
      title: 'Winter Color & Dan Belt Promotion Test',
      testDate,
      testTime: '10:00 AM - 1:30 PM',
      venue: 'Main Championship Arena',
      examinerName: 'Master Mehraj Aslam',
      eligibleBelts: ['White Belt', 'Yellow Belt', 'Green Belt', 'Blue Belt', 'Red Belt'],
      gradingFee: 2500,
      minAttendanceRequired: 1,
      requirementsSummary:
        'Taegeuk Poomsae 1-7, basic kicking combinations, 1-step sparring, and board breaking.',
      status: 'scheduled',
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });

    await batch3.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'attendance_vouchers_rules');
  }
}
