import React, { useState, useEffect, useMemo } from 'react';
import {
  Award,
  Plus,
  Pencil,
  Trash2,
  Calendar,
  MapPin,
  MessageCircle,
  CheckCircle2,
  Copy,
  Send,
  ArrowRight,
  X,
  Printer,
} from 'lucide-react';
import {
  collection,
  doc,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  onSnapshot,
  limit,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BELT_RANKS,
  NEXT_BELT_MAP,
  type BeltPromotionTest,
  type BeltTestCandidate,
  type BeltTestStatus,
  type CandidateReadinessStatus,
  type Student,
  type AttendanceRecord,
  type FeeVoucher,
} from '../types/academy';
import {
  buildBeltReadinessMessage,
  buildWhatsappLink,
  logWhatsappMessage,
  sendViaServerOrFallback,
} from '../lib/whatsapp';

interface BeltTestsTabProps {
  ownerId: string;
  beltTests: BeltPromotionTest[];
  students: Student[];
  attendance: AttendanceRecord[];
  vouchers: FeeVoucher[];
  whatsappCloudConfigured: boolean;
  onToast: (msg: string) => void;
}

const DEFAULT_READINESS_TEMPLATE =
  'Assalam o Alaikum {{parentName}}, {{studentName}} ({{rollNo}}, {{currentBelt}}) is eligible for promotion testing to {{targetBelt}} at Pak & World Strikers TKD Academy.\n\nTest: {{testTitle}}\nDate & Time: {{testDate}} · {{testTime}}\nVenue: {{venue}}\nExaminer: {{examiner}}\nGrading Fee: {{gradingFee}}\nRequirements: {{requirements}}\n\nAttendance: {{attendanceCount}} sessions logged. {{feeNote}} Please arrive 20 mins early in clean white Dobok.';

export const BeltTestsTab: React.FC<BeltTestsTabProps> = ({
  ownerId,
  beltTests,
  students,
  attendance,
  vouchers,
  whatsappCloudConfigured,
  onToast,
}) => {
  const [selectedTestId, setSelectedTestId] = useState<string>(
    beltTests[0]?.id || ''
  );
  const [candidates, setCandidates] = useState<BeltTestCandidate[]>([]);
  const [readinessFilter, setReadinessFilter] = useState<
    'all' | 'ready' | 'needs_practice' | 'notified' | 'promoted'
  >('all');

  const [noticeTemplate, setNoticeTemplate] = useState(DEFAULT_READINESS_TEMPLATE);
  const [showTemplateEditor, setShowTemplateEditor] = useState(false);
  const [previewStudent, setPreviewStudent] = useState<Student | null>(null);
  const [previewText, setPreviewText] = useState('');
  const [bulkSending, setBulkSending] = useState(false);
  const [certificateCandidate, setCertificateCandidate] = useState<{
    student: Student;
    promotedBelt: string;
  } | null>(null);

  const [modalOpen, setModalOpen] = useState(false);
  const [editingTest, setEditingTest] = useState<BeltPromotionTest | null>(null);
  const [savingTest, setSavingTest] = useState(false);

  const [form, setForm] = useState({
    title: '',
    testDate: new Date().toISOString().slice(0, 10),
    testTime: '10:00 AM - 1:00 PM',
    venue: 'Main Championship Arena',
    examinerName: 'Master Mehraj Aslam',
    eligibleBelts: ['White Belt', 'Yellow Belt', 'Green Belt', 'Blue Belt', 'Red Belt'] as string[],
    gradingFee: '2500',
    minAttendanceRequired: '1',
    requirementsSummary:
      'Taegeuk Poomsae, basic kicking combinations, 1-step sparring, and board breaking.',
    status: 'scheduled' as BeltTestStatus,
  });

  // Keep selectedTestId synced when tests load or change
  useEffect(() => {
    if (!selectedTestId && beltTests.length > 0) {
      setSelectedTestId(beltTests[0].id);
    } else if (
      selectedTestId &&
      beltTests.length > 0 &&
      !beltTests.some((t) => t.id === selectedTestId)
    ) {
      setSelectedTestId(beltTests[0].id);
    }
  }, [beltTests, selectedTestId]);

  const selectedTest = useMemo(
    () => beltTests.find((t) => t.id === selectedTestId) || beltTests[0] || null,
    [beltTests, selectedTestId]
  );

  // Subscribe to candidates subcollection for the active belt test
  useEffect(() => {
    if (!selectedTest) {
      setCandidates([]);
      return;
    }
    const unsub = onSnapshot(
      queryCandidates(selectedTest.id),
      (snap) => {
        setCandidates(
          snap.docs.map((d) => ({ id: d.id, ...d.data() } as BeltTestCandidate))
        );
      },
      (err) =>
        handleFirestoreError(
          err,
          OperationType.LIST,
          `beltTests/${selectedTest.id}/candidates`
        )
    );
    return unsub;
  }, [selectedTest?.id]);

  function queryCandidates(testId: string) {
    return collection(db, 'beltTests', testId, 'candidates');
  }

  const candidateMap = useMemo(() => {
    const map = new Map<string, BeltTestCandidate>();
    candidates.forEach((c) => map.set(c.studentId, c));
    return map;
  }, [candidates]);

  const attendanceCounts = useMemo(() => {
    const map = new Map<string, number>();
    attendance.forEach((rec) => {
      if (rec.status === 'present' || rec.status === 'late') {
        map.set(rec.studentId, (map.get(rec.studentId) || 0) + 1);
      }
    });
    return map;
  }, [attendance]);

  const overdueStudentIds = useMemo(() => {
    const set = new Set<string>();
    vouchers.forEach((v) => {
      if (v.status === 'overdue') {
        set.add(v.studentId);
      }
    });
    return set;
  }, [vouchers]);

  const eligibleAthletes = useMemo(() => {
    if (!selectedTest) return [];
    return students
      .filter(
        (s) =>
          s.status === 'active' &&
          selectedTest.eligibleBelts.includes(s.beltRank)
      )
      .map((student) => {
        const saved = candidateMap.get(student.id) || null;
        const presentCount = attendanceCounts.get(student.id) || 0;
        const hasOverdueFee = overdueStudentIds.has(student.id);
        const meetsAttendance = presentCount >= selectedTest.minAttendanceRequired;
        const computedStatus: CandidateReadinessStatus = saved
          ? saved.readinessStatus
          : meetsAttendance && !hasOverdueFee
          ? 'ready'
          : 'needs_practice';

        return {
          student,
          saved,
          presentCount,
          hasOverdueFee,
          meetsAttendance,
          computedStatus,
          targetBelt: saved?.targetBelt || NEXT_BELT_MAP[student.beltRank] || 'Next Rank',
          notifiedWhatsapp: Boolean(saved?.notifiedWhatsapp),
        };
      });
  }, [
    selectedTest,
    students,
    candidateMap,
    attendanceCounts,
    overdueStudentIds,
  ]);

  const filteredAthletes = useMemo(() => {
    return eligibleAthletes.filter((item) => {
      if (readinessFilter === 'all') return true;
      if (readinessFilter === 'notified') return item.notifiedWhatsapp;
      return item.computedStatus === readinessFilter;
    });
  }, [eligibleAthletes, readinessFilter]);

  const summaryStats = useMemo(() => {
    const readyCount = eligibleAthletes.filter(
      (a) => a.computedStatus === 'ready'
    ).length;
    const notifiedCount = eligibleAthletes.filter(
      (a) => a.notifiedWhatsapp
    ).length;
    const promotedCount = eligibleAthletes.filter(
      (a) => a.computedStatus === 'promoted'
    ).length;
    return {
      total: eligibleAthletes.length,
      readyCount,
      notifiedCount,
      promotedCount,
    };
  }, [eligibleAthletes]);

  const openAddTest = () => {
    setEditingTest(null);
    const nextTwoWeeks = new Date(Date.now() + 14 * 86400000)
      .toISOString()
      .slice(0, 10);
    setForm({
      title: 'Color & Black Belt Promotion Grading',
      testDate: nextTwoWeeks,
      testTime: '10:00 AM - 1:00 PM',
      venue: 'Main Championship Arena',
      examinerName: 'Master Mehraj Aslam',
      eligibleBelts: ['White Belt', 'Yellow Belt', 'Green Belt', 'Blue Belt', 'Red Belt'],
      gradingFee: '2500',
      minAttendanceRequired: '1',
      requirementsSummary:
        'Taegeuk Poomsae, basic kicking combinations, 1-step sparring, and board breaking.',
      status: 'scheduled',
    });
    setModalOpen(true);
  };

  const openEditTest = (test: BeltPromotionTest) => {
    setEditingTest(test);
    setForm({
      title: test.title,
      testDate: test.testDate,
      testTime: test.testTime,
      venue: test.venue,
      examinerName: test.examinerName,
      eligibleBelts: [...test.eligibleBelts],
      gradingFee: String(test.gradingFee),
      minAttendanceRequired: String(test.minAttendanceRequired),
      requirementsSummary: test.requirementsSummary,
      status: test.status,
    });
    setModalOpen(true);
  };

  const toggleBeltSelection = (belt: string) => {
    setForm((prev) => {
      const exists = prev.eligibleBelts.includes(belt);
      if (exists && prev.eligibleBelts.length === 1) {
        return prev;
      }
      return {
        ...prev,
        eligibleBelts: exists
          ? prev.eligibleBelts.filter((b) => b !== belt)
          : [...prev.eligibleBelts, belt],
      };
    });
  };

  const handleSaveTest = async (e: React.FormEvent) => {
    e.preventDefault();
    if (form.eligibleBelts.length === 0) {
      onToast('Select at least one eligible belt rank.');
      return;
    }

    const gradingFee = Number(form.gradingFee);
    const minAttendanceRequired = Number(form.minAttendanceRequired);
    if (Number.isNaN(gradingFee) || gradingFee < 0) {
      onToast('Enter a valid grading fee.');
      return;
    }

    setSavingTest(true);
    try {
      const payload = {
        title: form.title.trim().slice(0, 140),
        testDate: form.testDate,
        testTime: form.testTime.trim().slice(0, 80),
        venue: form.venue.trim().slice(0, 120),
        examinerName: form.examinerName.trim().slice(0, 100),
        eligibleBelts: form.eligibleBelts.slice(0, 15),
        gradingFee,
        minAttendanceRequired: Math.max(0, minAttendanceRequired || 0),
        requirementsSummary: form.requirementsSummary.trim().slice(0, 600),
        status: form.status,
      };

      if (editingTest) {
        try {
          await updateDoc(doc(db, 'beltTests', editingTest.id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `beltTests/${editingTest.id}`);
        }
        onToast(`Updated belt promotion test "${payload.title}".`);
      } else {
        try {
          const ref = await addDoc(collection(db, 'beltTests'), {
            ownerId,
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setSelectedTestId(ref.id);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'beltTests');
        }
        onToast(`Scheduled belt promotion test "${payload.title}".`);
      }
      setModalOpen(false);
    } finally {
      setSavingTest(false);
    }
  };

  const handleDeleteTest = async (test: BeltPromotionTest) => {
    try {
      await deleteDoc(doc(db, 'beltTests', test.id));
      onToast(`Removed test "${test.title}".`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `beltTests/${test.id}`);
    }
  };

  const upsertCandidateState = async (
    student: Student,
    updates: {
      readinessStatus?: CandidateReadinessStatus;
      notifiedWhatsapp?: boolean;
      coachNotes?: string;
    }
  ) => {
    if (!selectedTest) return;
    const existing = candidateMap.get(student.id);
    const ref = doc(db, 'beltTests', selectedTest.id, 'candidates', student.id);
    const targetBelt = NEXT_BELT_MAP[student.beltRank] || 'Next Rank';

    if (existing) {
      try {
        await updateDoc(ref, {
          studentName: student.studentName.slice(0, 120),
          currentBelt: student.beltRank.slice(0, 60),
          targetBelt: targetBelt.slice(0, 60),
          readinessStatus: updates.readinessStatus ?? existing.readinessStatus,
          notifiedWhatsapp: updates.notifiedWhatsapp ?? existing.notifiedWhatsapp,
          coachNotes: (updates.coachNotes ?? existing.coachNotes).slice(0, 300),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.UPDATE,
          `beltTests/${selectedTest.id}/candidates/${student.id}`
        );
      }
    } else {
      const presentCount = attendanceCounts.get(student.id) || 0;
      const hasOverdueFee = overdueStudentIds.has(student.id);
      const defaultStatus: CandidateReadinessStatus =
        presentCount >= selectedTest.minAttendanceRequired && !hasOverdueFee
          ? 'ready'
          : 'needs_practice';

      try {
        await setDoc(ref, {
          ownerId,
          testId: selectedTest.id,
          studentId: student.id,
          studentName: student.studentName.slice(0, 120),
          currentBelt: student.beltRank.slice(0, 60),
          targetBelt: targetBelt.slice(0, 60),
          readinessStatus: updates.readinessStatus ?? defaultStatus,
          notifiedWhatsapp: updates.notifiedWhatsapp ?? false,
          coachNotes: (updates.coachNotes ?? '').slice(0, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(
          err,
          OperationType.CREATE,
          `beltTests/${selectedTest.id}/candidates/${student.id}`
        );
      }
    }
  };

  const handlePromoteAthlete = async (
    student: Student,
    targetBelt: string
  ) => {
    if (!selectedTest) return;
    await upsertCandidateState(student, {
      readinessStatus: 'promoted',
      coachNotes: `Promoted to ${targetBelt} on ${selectedTest.testDate}`,
    });

    try {
      await updateDoc(doc(db, 'students', student.id), {
        beltRank: targetBelt.slice(0, 60),
        updatedAt: serverTimestamp(),
      });
      onToast(`${student.studentName} promoted to ${targetBelt}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `students/${student.id}`);
    }
  };

  const handleRecordNoticeSent = async (
    student: Student,
    messageText: string,
    mode: 'whatsapp_link' | 'cloud_api'
  ) => {
    await upsertCandidateState(student, { notifiedWhatsapp: true });
    await logWhatsappMessage({
      ownerId,
      studentId: student.id,
      recipientName: student.parentName,
      recipientPhone: student.parentWhatsapp,
      direction: 'outbound',
      category: 'belt_test',
      messageText,
      deliveryMode: mode,
      status: 'sent',
    });
    onToast(`Rank readiness notice logged for ${student.studentName}.`);
  };

  const handleBulkSendReady = async () => {
    if (!selectedTest) return;
    const targets = eligibleAthletes.filter(
      (a) => a.computedStatus === 'ready' && !a.notifiedWhatsapp
    );
    if (targets.length === 0) {
      onToast('All ready athletes have already been notified.');
      return;
    }

    setBulkSending(true);
    try {
      let sentCount = 0;
      for (const item of targets) {
        const msg = buildBeltReadinessMessage({
          student: item.student,
          test: selectedTest,
          presentCount: item.presentCount,
          hasOverdueFee: item.hasOverdueFee,
          customTemplate: noticeTemplate,
        });
        const result = await sendViaServerOrFallback(item.student.parentWhatsapp, msg);
        await upsertCandidateState(item.student, {
          readinessStatus: 'ready',
          notifiedWhatsapp: true,
        });
        await logWhatsappMessage({
          ownerId,
          studentId: item.student.id,
          recipientName: item.student.parentName,
          recipientPhone: item.student.parentWhatsapp,
          direction: 'outbound',
          category: 'belt_test',
          messageText: msg,
          deliveryMode: result.deliveredVia,
          status: 'sent',
        });
        sentCount += 1;
      }
      onToast(
        whatsappCloudConfigured
          ? `Dispatched ${sentCount} WhatsApp rank readiness notices via Cloud API.`
          : `Prepared & logged ${sentCount} rank readiness notices.`
      );
    } finally {
      setBulkSending(false);
    }
  };

  const openNoticePreview = (item: (typeof eligibleAthletes)[number]) => {
    if (!selectedTest) return;
    const msg = buildBeltReadinessMessage({
      student: item.student,
      test: selectedTest,
      presentCount: item.presentCount,
      hasOverdueFee: item.hasOverdueFee,
      customTemplate: noticeTemplate,
    });
    setPreviewStudent(item.student);
    setPreviewText(msg);
  };

  // Avoid unused limit warning if kept for query helper clarity
  void limit;

  return (
    <div className="space-y-6">
      {/* Header Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Belt Promotion Test Schedule &amp; Rank Readiness
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Schedule Kukkiwon / color-belt grading dates, evaluate student attendance &amp; fee eligibility, and send WhatsApp rank readiness notices.
          </p>
        </div>

        <button
          type="button"
          onClick={openAddTest}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Schedule Belt Test
        </button>
      </div>

      {beltTests.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <Award className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">
            No belt promotion tests scheduled
          </h3>
          <p className="text-sm text-slate-500 mt-1 mb-5 max-w-md mx-auto">
            Create an upcoming belt promotion test to automatically identify eligible athletes and notify parents via WhatsApp.
          </p>
          <button
            type="button"
            onClick={openAddTest}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Schedule First Belt Test
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Scheduled Tests List */}
          <div className="lg:col-span-4 bg-white border border-slate-200 rounded-xl divide-y divide-slate-100">
            <div className="px-5 py-4">
              <h3 className="text-sm font-semibold text-slate-900">
                Scheduled Grading Events ({beltTests.length})
              </h3>
            </div>
            {beltTests.map((test) => {
              const isSelected = selectedTest?.id === test.id;
              return (
                <div
                  key={test.id}
                  onClick={() => setSelectedTestId(test.id)}
                  className={`p-4 cursor-pointer transition-colors ${
                    isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/50'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="font-semibold text-sm text-slate-900">
                      {test.title}
                    </div>
                    <span
                      className={`text-xs font-medium capitalize shrink-0 ${
                        test.status === 'scheduled'
                          ? 'text-emerald-700'
                          : test.status === 'completed'
                          ? 'text-slate-600'
                          : 'text-red-600'
                      }`}
                    >
                      {test.status}
                    </span>
                  </div>

                  <div className="mt-2 space-y-1 text-xs text-slate-500">
                    <div className="flex items-center gap-1.5 font-mono tabular-nums text-slate-700">
                      <Calendar className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {test.testDate} · {test.testTime}
                    </div>
                    <div className="flex items-center gap-1.5">
                      <MapPin className="w-3.5 h-3.5 text-slate-400 shrink-0" />
                      {test.venue} · {test.examinerName}
                    </div>
                    <div className="font-mono tabular-nums text-slate-600">
                      Fee: PKR {test.gradingFee.toLocaleString()} · Min {test.minAttendanceRequired} sessions
                    </div>
                    <div className="text-slate-500">
                      Belts: {test.eligibleBelts.join(', ')}
                    </div>
                  </div>

                  <div className="mt-3 flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        openEditTest(test);
                      }}
                      title="Edit Test"
                      className="p-1.5 rounded text-slate-500 hover:bg-slate-200/60 cursor-pointer"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                    </button>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        void handleDeleteTest(test);
                      }}
                      title="Delete Test"
                      className="p-1.5 rounded text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Right Column: Candidate Readiness & Automated WhatsApp Notices */}
          {selectedTest && (
            <div className="lg:col-span-8 space-y-5">
              {/* Summary & Notice Controls */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h3 className="text-base font-semibold text-slate-900">
                      {selectedTest.title}
                    </h3>
                    <div className="text-xs text-slate-500 mt-0.5 font-mono tabular-nums">
                      {summaryStats.total} eligible · {summaryStats.readyCount} ready ·{' '}
                      {summaryStats.notifiedCount} notified · {summaryStats.promotedCount} promoted
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setShowTemplateEditor((v) => !v)}
                      className="px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer whitespace-nowrap"
                    >
                      {showTemplateEditor ? 'Hide Notice Template' : 'Customize Notice Template'}
                    </button>
                    <button
                      type="button"
                      onClick={handleBulkSendReady}
                      disabled={bulkSending}
                      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                    >
                      <Send className="w-3.5 h-3.5" />
                      {bulkSending
                        ? 'Dispatching...'
                        : whatsappCloudConfigured
                        ? 'Send Ready Notices (API)'
                        : 'Log All Ready Notices'}
                    </button>
                  </div>
                </div>

                {showTemplateEditor && (
                  <div className="pt-3 border-t border-slate-100 space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-medium text-slate-700">
                        Rank Readiness WhatsApp Template
                      </label>
                      <button
                        type="button"
                        onClick={() => setNoticeTemplate(DEFAULT_READINESS_TEMPLATE)}
                        className="text-xs text-red-600 hover:text-red-700 cursor-pointer"
                      >
                        Reset Default
                      </button>
                    </div>
                    <textarea
                      rows={4}
                      value={noticeTemplate}
                      onChange={(e) => setNoticeTemplate(e.target.value)}
                      className="w-full p-3 text-xs border border-slate-200 rounded-lg"
                    />
                    <div className="text-xs text-slate-500">
                      Placeholders: {'{{parentName}}'}, {'{{studentName}}'}, {'{{currentBelt}}'}, {'{{targetBelt}}'}, {'{{testDate}}'}, {'{{testTime}}'}, {'{{venue}}'}, {'{{gradingFee}}'}, {'{{attendanceCount}}'}, {'{{feeNote}}'}
                    </div>
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1 p-1 bg-slate-100 rounded-lg w-fit">
                  {(
                    [
                      ['all', 'All Eligible'],
                      ['ready', 'Ready'],
                      ['needs_practice', 'Needs Practice'],
                      ['notified', 'Notified'],
                      ['promoted', 'Promoted'],
                    ] as const
                  ).map(([key, label]) => (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setReadinessFilter(key)}
                      className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                        readinessFilter === key
                          ? 'bg-white text-slate-900 shadow-xs'
                          : 'text-slate-600 hover:text-slate-900'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Eligible Candidates Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                {filteredAthletes.length === 0 ? (
                  <div className="p-10 text-center text-sm text-slate-500">
                    No active athletes match this belt test or readiness filter.
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                          <th className="py-3 px-4">Athlete</th>
                          <th className="py-3 px-4">Rank Promotion</th>
                          <th className="py-3 px-4">Checks</th>
                          <th className="py-3 px-4">Readiness</th>
                          <th className="py-3 px-4 text-right">WhatsApp &amp; Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-sm">
                        {filteredAthletes.map((item) => {
                          const msg = buildBeltReadinessMessage({
                            student: item.student,
                            test: selectedTest,
                            presentCount: item.presentCount,
                            hasOverdueFee: item.hasOverdueFee,
                            customTemplate: noticeTemplate,
                          });

                          return (
                            <tr key={item.student.id} className="hover:bg-slate-50/60">
                              <td className="py-3.5 px-4">
                                <div className="font-semibold text-slate-900">
                                  {item.student.studentName}
                                </div>
                                <div className="text-xs text-slate-500 font-mono tabular-nums">
                                  {item.student.rollNo} · {item.student.parentName}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-xs">
                                <div className="font-medium text-slate-700 inline-flex items-center gap-1.5">
                                  <span>{item.student.beltRank}</span>
                                  <ArrowRight className="w-3 h-3 text-slate-400" />
                                  <span className="font-semibold text-slate-900">
                                    {item.targetBelt}
                                  </span>
                                </div>
                              </td>
                              <td className="py-3.5 px-4 text-xs font-mono tabular-nums">
                                <div
                                  className={
                                    item.meetsAttendance
                                      ? 'text-emerald-700'
                                      : 'text-amber-700'
                                  }
                                >
                                  {item.presentCount} / {selectedTest.minAttendanceRequired} sessions
                                </div>
                                <div
                                  className={
                                    item.hasOverdueFee ? 'text-red-600' : 'text-slate-500'
                                  }
                                >
                                  {item.hasOverdueFee ? 'Overdue fee' : 'Fee clear'}
                                </div>
                              </td>
                              <td className="py-3.5 px-4 whitespace-nowrap">
                                <select
                                  value={item.computedStatus}
                                  aria-label={`Readiness status for ${item.student.studentName}`}
                                  onChange={(e) =>
                                    upsertCandidateState(item.student, {
                                      readinessStatus: e.target
                                        .value as CandidateReadinessStatus,
                                    })
                                  }
                                  className={`px-2.5 py-1 text-xs font-semibold border border-slate-200 rounded-md bg-white cursor-pointer ${
                                    item.computedStatus === 'ready' ||
                                    item.computedStatus === 'promoted'
                                      ? 'text-emerald-700'
                                      : item.computedStatus === 'needs_practice'
                                      ? 'text-amber-700'
                                      : 'text-slate-600'
                                  }`}
                                >
                                  <option value="ready">Ready</option>
                                  <option value="needs_practice">Needs Practice</option>
                                  <option value="deferred">Deferred</option>
                                  <option value="promoted">Promoted</option>
                                </select>
                                {item.notifiedWhatsapp && (
                                  <div className="text-xs text-emerald-700 mt-1 inline-flex items-center gap-1 ml-2">
                                    <CheckCircle2 className="w-3 h-3" />
                                    Notified
                                  </div>
                                )}
                              </td>
                              <td className="py-3.5 px-4 text-right whitespace-nowrap">
                                <div className="inline-flex items-center gap-2">
                                  <button
                                    type="button"
                                    onClick={() => openNoticePreview(item)}
                                    className="px-2.5 py-1.5 rounded-md border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                                  >
                                    Preview
                                  </button>

                                  <a
                                    href={buildWhatsappLink(
                                      item.student.parentWhatsapp,
                                      msg
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    onClick={() => {
                                      void handleRecordNoticeSent(
                                        item.student,
                                        msg,
                                        'whatsapp_link'
                                      );
                                    }}
                                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                                  >
                                    <MessageCircle className="w-3.5 h-3.5" />
                                    Notify Parent
                                  </a>

                                  {item.computedStatus !== 'promoted' ? (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        handlePromoteAthlete(
                                          item.student,
                                          item.targetBelt
                                        )
                                      }
                                      className="px-2.5 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                                    >
                                      Promote
                                    </button>
                                  ) : (
                                    <button
                                      type="button"
                                      onClick={() =>
                                        setCertificateCandidate({
                                          student: item.student,
                                          promotedBelt:
                                            item.saved?.targetBelt ||
                                            item.student.beltRank,
                                        })
                                      }
                                      className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-md border border-slate-300 text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                                    >
                                      <Printer className="w-3.5 h-3.5" />
                                      Certificate
                                    </button>
                                  )}
                                </div>
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Schedule / Edit Belt Promotion Test Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingTest
                  ? 'Edit Belt Promotion Test'
                  : 'Schedule Belt Promotion Test'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveTest} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Test Title *
                </label>
                <input
                  required
                  minLength={2}
                  maxLength={140}
                  value={form.title}
                  onChange={(e) => setForm({ ...form, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Test Date *
                  </label>
                  <input
                    required
                    type="date"
                    value={form.testDate}
                    onChange={(e) => setForm({ ...form, testDate: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Time Slot *
                  </label>
                  <input
                    required
                    maxLength={80}
                    value={form.testTime}
                    onChange={(e) => setForm({ ...form, testTime: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) =>
                      setForm({ ...form, status: e.target.value as BeltTestStatus })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="scheduled">Scheduled</option>
                    <option value="completed">Completed</option>
                    <option value="cancelled">Cancelled</option>
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Venue / Dojang Hall *
                  </label>
                  <input
                    required
                    maxLength={120}
                    value={form.venue}
                    onChange={(e) => setForm({ ...form, venue: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Examiner *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={form.examinerName}
                    onChange={(e) =>
                      setForm({ ...form, examinerName: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Grading Fee (PKR) *
                  </label>
                  <input
                    required
                    type="number"
                    min={0}
                    max={1000000}
                    value={form.gradingFee}
                    onChange={(e) => setForm({ ...form, gradingFee: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Min Attended Sessions for Readiness *
                  </label>
                  <input
                    required
                    type="number"
                    min={0}
                    max={500}
                    value={form.minAttendanceRequired}
                    onChange={(e) =>
                      setForm({ ...form, minAttendanceRequired: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-2">
                  Eligible Current Belt Ranks *
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
                  {BELT_RANKS.map((belt) => {
                    const checked = form.eligibleBelts.includes(belt);
                    return (
                      <label
                        key={belt}
                        className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs cursor-pointer ${
                          checked
                            ? 'border-red-600 bg-red-50 text-slate-900 font-medium'
                            : 'border-slate-200 text-slate-600'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleBeltSelection(belt)}
                          className="accent-red-600"
                        />
                        <span className="truncate">{belt}</span>
                      </label>
                    );
                  })}
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Grading Requirements &amp; Poomsae Focus *
                </label>
                <textarea
                  required
                  minLength={2}
                  maxLength={600}
                  rows={3}
                  value={form.requirementsSummary}
                  onChange={(e) =>
                    setForm({ ...form, requirementsSummary: e.target.value })
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="pt-3 flex items-center justify-end gap-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingTest}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                >
                  {savingTest
                    ? 'Saving...'
                    : editingTest
                    ? 'Save Changes'
                    : 'Schedule Belt Test'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Preview / Edit Personalized Rank Readiness Notice Modal */}
      {previewStudent && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Rank Readiness Notice: {previewStudent.studentName}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  To: {previewStudent.parentName} ({previewStudent.parentWhatsapp})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setPreviewStudent(null)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={8}
              value={previewText}
              onChange={(e) => setPreviewText(e.target.value)}
              className="w-full p-3 text-sm border border-slate-200 rounded-lg leading-relaxed"
            />

            <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(previewText);
                  onToast('Readiness notice copied.');
                }}
                className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                <Copy className="w-4 h-4" />
                Copy Text
              </button>

              <a
                href={buildWhatsappLink(previewStudent.parentWhatsapp, previewText)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  void handleRecordNoticeSent(
                    previewStudent,
                    previewText,
                    'whatsapp_link'
                  );
                  setPreviewStudent(null);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
              >
                <MessageCircle className="w-4 h-4" />
                Send on WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Printable Official Belt Promotion Certificate Modal */}
      {certificateCandidate && selectedTest && (
        <div className="fixed inset-0 z-50 bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white border-4 border-slate-900 rounded-xl max-w-2xl w-full p-8 sm:p-10 print-only-certificate space-y-6">
            <div className="flex items-start justify-between border-b-2 border-slate-900 pb-5">
              <div className="flex items-center gap-4">
                <img
                  src="/assets/aistudio/channels4_profile_6__df081c3c.jpg"
                  alt="Pak & World Strikers TKD Academy Crest"
                  className="w-16 h-16 rounded-full object-cover border border-slate-300"
                />
                <div>
                  <div className="text-xs font-semibold uppercase tracking-widest text-red-600">
                    Pak &amp; World Strikers Taekwondo Academy
                  </div>
                  <h3 className="text-2xl font-bold text-slate-900 mt-0.5">
                    Official Belt Promotion Certificate
                  </h3>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setCertificateCandidate(null)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 no-print cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="text-center py-4 space-y-3">
              <p className="text-xs uppercase tracking-widest text-slate-500">
                This certifies that
              </p>
              <div className="text-3xl font-bold text-slate-900">
                {certificateCandidate.student.studentName}
              </div>
              <div className="text-xs font-mono text-slate-500">
                Roll No: {certificateCandidate.student.rollNo} · Parent/Guardian:{' '}
                {certificateCandidate.student.parentName}
              </div>
              <p className="text-sm text-slate-700 max-w-lg mx-auto pt-2 leading-relaxed">
                has demonstrated discipline, Poomsae proficiency, Kyorugi spirit, and technical excellence in accordance with Taekwondo standards and is hereby promoted to the rank of
              </p>
              <div className="inline-block px-6 py-2.5 border-2 border-red-600 rounded-lg text-xl font-bold text-red-700 uppercase tracking-wide mt-2">
                {certificateCandidate.promotedBelt}
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 border-t border-slate-200 pt-5 text-xs">
              <div>
                <div className="text-slate-400">Grading Event</div>
                <div className="font-semibold text-slate-800 mt-0.5">
                  {selectedTest.title}
                </div>
              </div>
              <div>
                <div className="text-slate-400">Date &amp; Venue</div>
                <div className="font-mono text-slate-800 mt-0.5">
                  {selectedTest.testDate} · {selectedTest.venue}
                </div>
              </div>
              <div className="text-right">
                <div className="text-slate-400">Head Examiner</div>
                <div className="font-semibold text-slate-900 mt-0.5">
                  {selectedTest.examinerName}
                </div>
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 pt-2 no-print">
              <button
                type="button"
                onClick={() => setCertificateCandidate(null)}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print Certificate
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
