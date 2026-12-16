import React, { useState, useMemo } from 'react';
import {
  Check,
  XCircle,
  Clock,
  ShieldAlert,
  MessageCircle,
  CheckCheck,
  Download,
} from 'lucide-react';
import {
  doc,
  setDoc,
  updateDoc,
  writeBatch,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  Student,
  TrainingProgram,
  AttendanceRecord,
  AttendanceStatus,
  ReminderRule,
} from '../types/academy';
import {
  buildWhatsappLink,
  logWhatsappMessage,
  renderTemplatePlaceholders,
} from '../lib/whatsapp';

interface AttendanceTabProps {
  ownerId: string;
  students: Student[];
  programs: TrainingProgram[];
  attendance: AttendanceRecord[];
  reminderRules: ReminderRule[];
  onToast: (msg: string) => void;
}

export const AttendanceTab: React.FC<AttendanceTabProps> = ({
  ownerId,
  students,
  programs,
  attendance,
  reminderRules,
  onToast,
}) => {
  const [selectedDate, setSelectedDate] = useState(() =>
    new Date().toISOString().slice(0, 10)
  );
  const [batchFilter, setBatchFilter] = useState('all');
  const [savingId, setSavingId] = useState<string | null>(null);
  const [markingAll, setMarkingAll] = useState(false);

  const activeStudents = useMemo(() => {
    return students.filter((s) => {
      if (s.status !== 'active') return false;
      if (batchFilter !== 'all' && s.programId !== batchFilter) return false;
      return true;
    });
  }, [students, batchFilter]);

  const recordMap = useMemo(() => {
    const map = new Map<string, AttendanceRecord>();
    attendance
      .filter((a) => a.date === selectedDate)
      .forEach((a) => map.set(a.studentId, a));
    return map;
  }, [attendance, selectedDate]);

  const stats = useMemo(() => {
    let present = 0;
    let absent = 0;
    let late = 0;
    let excused = 0;
    for (const stu of activeStudents) {
      const rec = recordMap.get(stu.id);
      if (rec?.status === 'present') present++;
      else if (rec?.status === 'absent') absent++;
      else if (rec?.status === 'late') late++;
      else if (rec?.status === 'excused') excused++;
    }
    return { present, absent, late, excused };
  }, [activeStudents, recordMap]);

  const absenteeRule = useMemo(
    () =>
      reminderRules.find((r) => r.category === 'attendance_alert' && r.isEnabled) ||
      null,
    [reminderRules]
  );

  const markStatus = async (student: Student, status: AttendanceStatus) => {
    const docId = `${selectedDate}_${student.id}`;
    const existing = recordMap.get(student.id);
    setSavingId(student.id);
    try {
      if (existing) {
        try {
          await updateDoc(doc(db, 'attendance', existing.id), {
            status,
            studentName: student.studentName.slice(0, 120),
            parentName: student.parentName.slice(0, 120),
            parentWhatsapp: student.parentWhatsapp.slice(0, 32),
            programId: student.programId,
            programName: student.programName.slice(0, 120),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `attendance/${existing.id}`);
        }
      } else {
        try {
          await setDoc(doc(db, 'attendance', docId), {
            ownerId,
            studentId: student.id,
            studentName: student.studentName.slice(0, 120),
            parentName: student.parentName.slice(0, 120),
            parentWhatsapp: student.parentWhatsapp.slice(0, 32),
            programId: student.programId,
            programName: student.programName.slice(0, 120),
            date: selectedDate,
            status,
            notifiedWhatsapp: false,
            notes: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, `attendance/${docId}`);
        }
      }
      onToast(`${student.studentName} marked ${status}.`);
    } finally {
      setSavingId(null);
    }
  };

  const handleMarkAllPresent = async () => {
    if (activeStudents.length === 0) return;
    setMarkingAll(true);
    try {
      const batch = writeBatch(db);
      for (const stu of activeStudents) {
        const existing = recordMap.get(stu.id);
        const docId = existing ? existing.id : `${selectedDate}_${stu.id}`;
        if (existing) {
          batch.update(doc(db, 'attendance', docId), {
            status: 'present',
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(doc(db, 'attendance', docId), {
            ownerId,
            studentId: stu.id,
            studentName: stu.studentName.slice(0, 120),
            parentName: stu.parentName.slice(0, 120),
            parentWhatsapp: stu.parentWhatsapp.slice(0, 32),
            programId: stu.programId,
            programName: stu.programName.slice(0, 120),
            date: selectedDate,
            status: 'present',
            notifiedWhatsapp: false,
            notes: '',
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      onToast(`Marked ${activeStudents.length} athletes present for ${selectedDate}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'attendance');
    } finally {
      setMarkingAll(false);
    }
  };

  const buildAbsenteeMessage = (student: Student, record?: AttendanceRecord): string => {
    const program = programs.find((p) => p.id === student.programId) || null;
    if (absenteeRule) {
      return renderTemplatePlaceholders(absenteeRule.templateText, {
        student,
        program,
        attendance: record || {
          id: '',
          ownerId,
          studentId: student.id,
          studentName: student.studentName,
          parentName: student.parentName,
          parentWhatsapp: student.parentWhatsapp,
          programId: student.programId,
          programName: student.programName,
          date: selectedDate,
          status: 'absent',
          notifiedWhatsapp: false,
          notes: '',
        },
      });
    }
    return `Assalam o Alaikum ${student.parentName}, ${student.studentName} was marked ${
      record?.status || 'absent'
    } on ${selectedDate} in ${student.programName} at Pak & World Strikers TKD Academy.${
      program ? ` Next class schedule: ${program.days} at ${program.timeSlot}.` : ''
    }`;
  };

  const markNotified = async (student: Student, record?: AttendanceRecord) => {
    const msg = buildAbsenteeMessage(student, record);
    if (record) {
      try {
        await updateDoc(doc(db, 'attendance', record.id), {
          notifiedWhatsapp: true,
          updatedAt: serverTimestamp(),
        });
      } catch (err) {
        handleFirestoreError(err, OperationType.UPDATE, `attendance/${record.id}`);
      }
    }
    await logWhatsappMessage({
      ownerId,
      studentId: student.id,
      recipientName: student.parentName,
      recipientPhone: student.parentWhatsapp,
      direction: 'outbound',
      category: 'attendance_alert',
      messageText: msg,
      deliveryMode: 'whatsapp_link',
      status: 'sent',
    });
    onToast(`Logged attendance WhatsApp alert for ${student.parentName}.`);
  };

  const escapeCsvCell = (value: string): string => {
    const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
    return `"${safe.replace(/"/g, '""')}"`;
  };

  const handleExportMonthlyCsv = () => {
    const targetMonth = selectedDate.slice(0, 7);
    const studentRollMap = new Map<string, string>();
    students.forEach((s) => studentRollMap.set(s.id, s.rollNo));

    const monthlyRecords = attendance
      .filter((rec) => {
        if (!rec.date.startsWith(targetMonth)) return false;
        if (batchFilter !== 'all' && rec.programId !== batchFilter) return false;
        return true;
      })
      .sort((a, b) => {
        const byDate = a.date.localeCompare(b.date);
        if (byDate !== 0) return byDate;
        const byBatch = a.programName.localeCompare(b.programName);
        if (byBatch !== 0) return byBatch;
        return a.studentName.localeCompare(b.studentName);
      });

    if (monthlyRecords.length === 0) {
      onToast(`No attendance logs found for ${targetMonth}.`);
      return;
    }

    const headers = [
      'Date',
      'Roll No',
      'Athlete Name',
      'Training Batch',
      'Parent Name',
      'Parent WhatsApp',
      'Status',
      'WhatsApp Notified',
      'Notes',
    ];

    const rows = monthlyRecords.map((rec) => [
      rec.date,
      studentRollMap.get(rec.studentId) || '',
      rec.studentName,
      rec.programName,
      rec.parentName,
      rec.parentWhatsapp,
      rec.status,
      rec.notifiedWhatsapp ? 'Yes' : 'No',
      rec.notes || '',
    ]);

    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => escapeCsvCell(String(cell))).join(','))
      .join('\r\n');

    const blob = new Blob(['\uFEFF' + csvContent], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const batchSlug =
      batchFilter === 'all'
        ? 'all-batches'
        : (programs.find((p) => p.id === batchFilter)?.name || 'batch')
            .toLowerCase()
            .replace(/[^a-z0-9]+/g, '-');
    link.href = url;
    link.setAttribute('download', `attendance-${targetMonth}-${batchSlug}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);

    onToast(`Exported ${monthlyRecords.length} attendance records for ${targetMonth}.`);
  };

  return (
    <div className="space-y-6">
      {/* Controls & Summary */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <div>
            <label htmlFor="att-date" className="sr-only">
              Attendance Date
            </label>
            <input
              id="att-date"
              type="date"
              value={selectedDate}
              onChange={(e) => setSelectedDate(e.target.value)}
              className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white text-slate-800"
            />
          </div>

          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            aria-label="Filter attendance by training batch"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700"
          >
            <option value="all">All Training Batches</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name} ({p.timeSlot})
              </option>
            ))}
          </select>

          <div className="text-xs font-mono tabular-nums text-slate-600 flex items-center gap-3 px-2">
            <span className="text-emerald-700 font-semibold">Present: {stats.present}</span>
            <span aria-hidden="true">·</span>
            <span className="text-red-600 font-semibold">Absent: {stats.absent}</span>
            <span aria-hidden="true">·</span>
            <span className="text-amber-700 font-semibold">Late: {stats.late}</span>
            <span aria-hidden="true">·</span>
            <span className="text-slate-600">Excused: {stats.excused}</span>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportMonthlyCsv}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <Download className="w-4 h-4" />
            Export {selectedDate.slice(0, 7)} CSV
          </button>

          <button
            type="button"
            onClick={handleMarkAllPresent}
            disabled={markingAll || activeStudents.length === 0}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap shrink-0"
          >
            <CheckCheck className="w-4 h-4" />
            {markingAll ? 'Updating...' : 'Mark All Present'}
          </button>
        </div>
      </div>

      {/* Attendance Roll Call Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {activeStudents.length === 0 ? (
          <div className="p-12 text-center text-sm text-slate-500">
            No active athletes found for this training batch.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Roll No</th>
                  <th className="py-3 px-4">Athlete</th>
                  <th className="py-3 px-4">Batch &amp; Parent</th>
                  <th className="py-3 px-4">Attendance Status</th>
                  <th className="py-3 px-4 text-right">Parent WhatsApp Alert</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {activeStudents.map((stu) => {
                  const rec = recordMap.get(stu.id);
                  const currentStatus = rec?.status;
                  const isAbsentOrLate =
                    currentStatus === 'absent' || currentStatus === 'late';
                  const msg = buildAbsenteeMessage(stu, rec);

                  return (
                    <tr key={stu.id} className="hover:bg-slate-50/60">
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                        {stu.rollNo}
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">{stu.studentName}</div>
                        <div className="text-xs text-slate-500">{stu.beltRank}</div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="text-slate-800">{stu.programName}</div>
                        <div className="text-xs text-slate-500 font-mono tabular-nums">
                          {stu.parentName} · {stu.parentWhatsapp}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
                          <button
                            type="button"
                            disabled={savingId === stu.id}
                            onClick={() => markStatus(stu, 'present')}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              currentStatus === 'present'
                                ? 'bg-emerald-700 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <Check className="w-3.5 h-3.5" />
                            Present
                          </button>
                          <button
                            type="button"
                            disabled={savingId === stu.id}
                            onClick={() => markStatus(stu, 'absent')}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              currentStatus === 'absent'
                                ? 'bg-red-600 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <XCircle className="w-3.5 h-3.5" />
                            Absent
                          </button>
                          <button
                            type="button"
                            disabled={savingId === stu.id}
                            onClick={() => markStatus(stu, 'late')}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              currentStatus === 'late'
                                ? 'bg-amber-600 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <Clock className="w-3.5 h-3.5" />
                            Late
                          </button>
                          <button
                            type="button"
                            disabled={savingId === stu.id}
                            onClick={() => markStatus(stu, 'excused')}
                            className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
                              currentStatus === 'excused'
                                ? 'bg-slate-700 text-white'
                                : 'text-slate-600 hover:text-slate-900'
                            }`}
                          >
                            <ShieldAlert className="w-3.5 h-3.5" />
                            Excused
                          </button>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        {isAbsentOrLate ? (
                          <div className="inline-flex items-center gap-2">
                            {rec?.notifiedWhatsapp && (
                              <span className="text-xs text-emerald-700 font-medium">
                                Notified
                              </span>
                            )}
                            <a
                              href={buildWhatsappLink(stu.parentWhatsapp, msg)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                void markNotified(stu, rec);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 transition-colors"
                            >
                              <MessageCircle className="w-3.5 h-3.5" />
                              Send Alert
                            </a>
                          </div>
                        ) : (
                          <span className="text-xs text-slate-400">
                            {currentStatus ? 'No alert needed' : 'Unmarked'}
                          </span>
                        )}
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
  );
};
