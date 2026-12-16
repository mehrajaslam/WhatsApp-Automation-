import React, { useState, useMemo } from 'react';
import {
  Search,
  Plus,
  Pencil,
  Trash2,
  MessageCircle,
  X,
  Download,
  BarChart3,
  Award,
  CalendarCheck,
  Receipt,
} from 'lucide-react';
import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  BELT_RANKS,
  NEXT_BELT_MAP,
  type Student,
  type TrainingProgram,
  type StudentStatus,
  type AttendanceRecord,
  type FeeVoucher,
  type BeltPromotionTest,
} from '../types/academy';
import { buildWhatsappLink, logWhatsappMessage } from '../lib/whatsapp';

interface StudentsTabProps {
  ownerId: string;
  students: Student[];
  programs: TrainingProgram[];
  attendance: AttendanceRecord[];
  vouchers: FeeVoucher[];
  beltTests: BeltPromotionTest[];
  onToast: (msg: string) => void;
}

interface StudentFormState {
  rollNo: string;
  studentName: string;
  parentName: string;
  parentWhatsapp: string;
  athleteWhatsapp: string;
  beltRank: string;
  programId: string;
  monthlyFee: string;
  status: StudentStatus;
  notes: string;
}

export const StudentsTab: React.FC<StudentsTabProps> = ({
  ownerId,
  students,
  programs,
  attendance,
  vouchers,
  beltTests,
  onToast,
}) => {
  const [search, setSearch] = useState('');
  const [batchFilter, setBatchFilter] = useState('all');
  const [statusFilter, setStatusFilter] = useState<'all' | StudentStatus>('all');

  const [modalOpen, setModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<Student | null>(null);
  const [saving, setSaving] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Student | null>(null);

  const [quickMessageStudent, setQuickMessageStudent] = useState<Student | null>(null);
  const [quickMessageText, setQuickMessageText] = useState('');
  const [profileStudent, setProfileStudent] = useState<Student | null>(null);

  const [form, setForm] = useState<StudentFormState>({
    rollNo: '',
    studentName: '',
    parentName: '',
    parentWhatsapp: '',
    athleteWhatsapp: '',
    beltRank: 'White Belt',
    programId: programs[0]?.id || '',
    monthlyFee: '3500',
    status: 'active',
    notes: '',
  });

  const filteredStudents = useMemo(() => {
    const q = search.trim().toLowerCase();
    return students.filter((s) => {
      if (batchFilter !== 'all' && s.programId !== batchFilter) return false;
      if (statusFilter !== 'all' && s.status !== statusFilter) return false;
      if (!q) return true;
      return (
        s.studentName.toLowerCase().includes(q) ||
        s.rollNo.toLowerCase().includes(q) ||
        s.parentName.toLowerCase().includes(q) ||
        s.parentWhatsapp.toLowerCase().includes(q) ||
        s.beltRank.toLowerCase().includes(q)
      );
    });
  }, [students, search, batchFilter, statusFilter]);

  const openAddModal = () => {
    const nextNum = String(students.length + 1).padStart(3, '0');
    setEditingStudent(null);
    setForm({
      rollNo: `PWS-${nextNum}`,
      studentName: '',
      parentName: '',
      parentWhatsapp: '+92',
      athleteWhatsapp: '',
      beltRank: 'White Belt',
      programId: programs[0]?.id || '',
      monthlyFee: '3500',
      status: 'active',
      notes: '',
    });
    setModalOpen(true);
  };

  const openEditModal = (s: Student) => {
    setEditingStudent(s);
    setForm({
      rollNo: s.rollNo,
      studentName: s.studentName,
      parentName: s.parentName,
      parentWhatsapp: s.parentWhatsapp,
      athleteWhatsapp: s.athleteWhatsapp || '',
      beltRank: s.beltRank,
      programId: s.programId,
      monthlyFee: String(s.monthlyFee),
      status: s.status,
      notes: s.notes || '',
    });
    setModalOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    const selectedProg = programs.find((p) => p.id === form.programId);
    if (!selectedProg) {
      onToast('Please create or select a Training Program first.');
      return;
    }

    const monthlyFeeNum = Number(form.monthlyFee);
    if (Number.isNaN(monthlyFeeNum) || monthlyFeeNum < 0 || monthlyFeeNum > 1000000) {
      onToast('Monthly fee must be a valid amount.');
      return;
    }

    setSaving(true);
    try {
      const payload = {
        rollNo: form.rollNo.trim().slice(0, 32),
        studentName: form.studentName.trim().slice(0, 120),
        parentName: form.parentName.trim().slice(0, 120),
        parentWhatsapp: form.parentWhatsapp.trim().slice(0, 32),
        athleteWhatsapp: form.athleteWhatsapp.trim().slice(0, 32),
        beltRank: form.beltRank.trim().slice(0, 60),
        programId: selectedProg.id,
        programName: selectedProg.name.slice(0, 120),
        monthlyFee: monthlyFeeNum,
        status: form.status,
        notes: form.notes.trim().slice(0, 400),
      };

      if (editingStudent) {
        try {
          await updateDoc(doc(db, 'students', editingStudent.id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `students/${editingStudent.id}`);
        }
        onToast(`Updated athlete ${payload.studentName}.`);
      } else {
        try {
          await addDoc(collection(db, 'students'), {
            ownerId,
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'students');
        }
        onToast(`Added ${payload.studentName} to roster.`);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDeleteStudent = async () => {
    if (!deleteTarget) return;
    try {
      await deleteDoc(doc(db, 'students', deleteTarget.id));
      onToast(`Removed ${deleteTarget.studentName} from roster.`);
      setDeleteTarget(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `students/${deleteTarget.id}`);
    }
  };

  const openQuickWhatsapp = (s: Student) => {
    const prog = programs.find((p) => p.id === s.programId);
    const defaultMsg = `Assalam o Alaikum ${s.parentName}, update from Pak & World Strikers TKD Academy regarding ${s.studentName} (${s.beltRank}, ${s.programName}${prog ? ` · ${prog.days} at ${prog.timeSlot}` : ''}): `;
    setQuickMessageStudent(s);
    setQuickMessageText(defaultMsg);
  };

  const handleExportRosterCsv = () => {
    if (filteredStudents.length === 0) {
      onToast('No matching students to export.');
      return;
    }
    const escapeCell = (value: string) => {
      const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Roll No',
      'Athlete Name',
      'Belt Rank',
      'Training Batch',
      'Parent Name',
      'Parent WhatsApp',
      'Athlete WhatsApp',
      'Monthly Fee (PKR)',
      'Status',
      'Notes',
    ];
    const rows = filteredStudents.map((s) => [
      s.rollNo,
      s.studentName,
      s.beltRank,
      s.programName,
      s.parentName,
      s.parentWhatsapp,
      s.athleteWhatsapp || '',
      String(s.monthlyFee),
      s.status,
      s.notes || '',
    ]);
    const csvContent = [headers, ...rows]
      .map((row) => row.map((c) => escapeCell(String(c))).join(','))
      .join('\r\n');
    const blob = new Blob(['\uFEFF' + csvContent], {
      type: 'text/csv;charset=utf-8;',
    });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.setAttribute('download', `academy-students-roster.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onToast(`Exported ${filteredStudents.length} student profiles to CSV.`);
  };

  const profileData = useMemo(() => {
    if (!profileStudent) return null;
    const stuAttendance = attendance.filter((a) => a.studentId === profileStudent.id);
    const presentCount = stuAttendance.filter(
      (a) => a.status === 'present' || a.status === 'late'
    ).length;
    const absentCount = stuAttendance.filter((a) => a.status === 'absent').length;
    const ratePct =
      stuAttendance.length > 0
        ? Math.round((presentCount / stuAttendance.length) * 100)
        : 0;
    const stuVouchers = vouchers.filter((v) => v.studentId === profileStudent.id);
    const paidTotal = stuVouchers
      .filter((v) => v.status === 'paid')
      .reduce((acc, v) => acc + v.amount, 0);
    const openBalance = stuVouchers
      .filter((v) => v.status === 'pending' || v.status === 'overdue')
      .reduce((acc, v) => acc + v.amount, 0);
    const prog = programs.find((p) => p.id === profileStudent.programId) || null;
    const nextBelt = NEXT_BELT_MAP[profileStudent.beltRank] || 'Next Dan Rank';
    const matchingTest =
      beltTests.find(
        (t) =>
          t.status === 'scheduled' &&
          t.eligibleBelts.includes(profileStudent.beltRank)
      ) || null;

    const progressReportMsg = `Assalam o Alaikum ${profileStudent.parentName}, Athlete Progress Update from Pak & World Strikers TKD Academy:\n\nAthlete: ${profileStudent.studentName} (${profileStudent.rollNo})\nCurrent Belt: ${profileStudent.beltRank} (Next: ${nextBelt})\nBatch: ${profileStudent.programName}${prog ? ` (${prog.days} · ${prog.timeSlot})` : ''}\nAttendance: ${presentCount}/${stuAttendance.length} sessions (${ratePct}%)\nFee Balance: ${openBalance > 0 ? `PKR ${openBalance.toLocaleString()} pending` : 'All cleared'}${matchingTest ? `\nUpcoming Belt Test: ${matchingTest.title} on ${matchingTest.testDate}` : ''}\n\nThank you for supporting your athlete's discipline and progress!`;

    return {
      stuAttendance,
      presentCount,
      absentCount,
      ratePct,
      stuVouchers,
      paidTotal,
      openBalance,
      prog,
      nextBelt,
      matchingTest,
      progressReportMsg,
    };
  }, [profileStudent, attendance, vouchers, programs, beltTests]);

  return (
    <div className="space-y-6">
      {/* Filter & Actions Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-4">
        <div className="flex flex-col sm:flex-row sm:items-center gap-3 flex-1">
          <div className="relative flex-1 max-w-sm">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search athlete, roll no, parent, or belt..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600/20 focus:border-red-600"
            />
          </div>

          <select
            value={batchFilter}
            onChange={(e) => setBatchFilter(e.target.value)}
            aria-label="Filter by training batch"
            className="px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white text-slate-700 focus:outline-none focus:ring-2 focus:ring-red-600/20"
          >
            <option value="all">All Training Batches</option>
            {programs.map((p) => (
              <option key={p.id} value={p.id}>
                {p.name}
              </option>
            ))}
          </select>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg shrink-0">
            {(['all', 'active', 'paused'] as const).map((st) => (
              <button
                key={st}
                type="button"
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 text-xs font-medium rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap ${
                  statusFilter === st
                    ? 'bg-white text-slate-900 shadow-xs'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                {st}
              </button>
            ))}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={handleExportRosterCsv}
            className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-4 h-4" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={openAddModal}
            className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Add Student
          </button>
        </div>
      </div>

      {/* Students Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredStudents.length === 0 ? (
          <div className="p-12 text-center">
            <h3 className="text-base font-semibold text-slate-900">
              {students.length === 0 ? 'No students enrolled yet' : 'No matching athletes found'}
            </h3>
            <p className="text-sm text-slate-500 mt-1 mb-5">
              {students.length === 0
                ? 'Enroll your first Taekwondo student with parent WhatsApp contact and batch assignment.'
                : 'Try adjusting your search query or training batch filter.'}
            </p>
            {students.length === 0 && (
              <button
                type="button"
                onClick={openAddModal}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors cursor-pointer"
              >
                <Plus className="w-4 h-4" />
                Enroll First Student
              </button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Roll No</th>
                  <th className="py-3 px-4">Athlete &amp; Belt</th>
                  <th className="py-3 px-4">Training Batch</th>
                  <th className="py-3 px-4">Parent &amp; WhatsApp</th>
                  <th className="py-3 px-4 text-right">Monthly Fee</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredStudents.map((s) => (
                  <tr key={s.id} className="hover:bg-slate-50/70 transition-colors">
                    <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-600 whitespace-nowrap">
                      {s.rollNo}
                    </td>
                    <td className="py-3.5 px-4">
                      <button
                        type="button"
                        onClick={() => setProfileStudent(s)}
                        className="font-semibold text-slate-900 hover:text-red-600 transition-colors text-left cursor-pointer"
                      >
                        {s.studentName}
                      </button>
                      <div className="text-xs text-slate-500 mt-0.5">{s.beltRank}</div>
                    </td>
                    <td className="py-3.5 px-4 text-slate-700">
                      <div className="font-medium text-slate-800">{s.programName}</div>
                      {s.notes && (
                        <div className="text-xs text-slate-500 truncate max-w-[220px]">{s.notes}</div>
                      )}
                    </td>
                    <td className="py-3.5 px-4">
                      <div className="text-slate-900">{s.parentName}</div>
                      <div className="font-mono text-xs tabular-nums text-slate-500">
                        {s.parentWhatsapp}
                      </div>
                    </td>
                    <td className="py-3.5 px-4 text-right font-mono tabular-nums text-slate-900 whitespace-nowrap">
                      PKR {s.monthlyFee.toLocaleString()}
                    </td>
                    <td className="py-3.5 px-4 whitespace-nowrap">
                      <span
                        className={`text-xs font-medium capitalize ${
                          s.status === 'active'
                            ? 'text-emerald-700'
                            : s.status === 'paused'
                            ? 'text-amber-700'
                            : 'text-slate-500'
                        }`}
                      >
                        {s.status}
                      </span>
                    </td>
                    <td className="py-3.5 px-4 text-right whitespace-nowrap">
                      <div className="inline-flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() => setProfileStudent(s)}
                          title="Athlete 360° Progress Card"
                          className="p-2 rounded-md text-slate-700 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <BarChart3 className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openQuickWhatsapp(s)}
                          title="Send WhatsApp Message"
                          className="p-2 rounded-md text-emerald-700 hover:bg-emerald-50 transition-colors cursor-pointer"
                        >
                          <MessageCircle className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => openEditModal(s)}
                          title="Edit Student"
                          className="p-2 rounded-md text-slate-600 hover:bg-slate-100 transition-colors cursor-pointer"
                        >
                          <Pencil className="w-4 h-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setDeleteTarget(s)}
                          title="Delete Student"
                          className="p-2 rounded-md text-red-600 hover:bg-red-50 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* Add / Edit Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingStudent ? 'Edit Student Profile' : 'Enroll New Student'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveStudent} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Roll Number *
                  </label>
                  <input
                    required
                    maxLength={32}
                    value={form.rollNo}
                    onChange={(e) => setForm({ ...form, rollNo: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Athlete Full Name *
                  </label>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={form.studentName}
                    onChange={(e) => setForm({ ...form, studentName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Parent / Guardian Name *
                  </label>
                  <input
                    required
                    minLength={2}
                    maxLength={120}
                    value={form.parentName}
                    onChange={(e) => setForm({ ...form, parentName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Parent WhatsApp Number *
                  </label>
                  <input
                    required
                    minLength={7}
                    maxLength={32}
                    placeholder="+923001234567"
                    value={form.parentWhatsapp}
                    onChange={(e) => setForm({ ...form, parentWhatsapp: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600/20"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Athlete WhatsApp (Optional)
                  </label>
                  <input
                    maxLength={32}
                    placeholder="+92300..."
                    value={form.athleteWhatsapp}
                    onChange={(e) => setForm({ ...form, athleteWhatsapp: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-red-600/20"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Belt Rank *
                  </label>
                  <select
                    value={form.beltRank}
                    onChange={(e) => setForm({ ...form, beltRank: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {BELT_RANKS.map((rank) => (
                      <option key={rank} value={rank}>
                        {rank}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Training Program / Batch *
                  </label>
                  <select
                    required
                    value={form.programId}
                    onChange={(e) => setForm({ ...form, programId: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    {programs.length === 0 ? (
                      <option value="">Create a program first</option>
                    ) : (
                      programs.map((p) => (
                        <option key={p.id} value={p.id}>
                          {p.name} ({p.timeSlot})
                        </option>
                      ))
                    )}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Monthly Fee (PKR) *
                  </label>
                  <input
                    required
                    type="number"
                    min={0}
                    max={1000000}
                    value={form.monthlyFee}
                    onChange={(e) => setForm({ ...form, monthlyFee: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as StudentStatus })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="paused">Paused</option>
                    <option value="graduated">Graduated</option>
                  </select>
                </div>
                <div className="sm:col-span-2">
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Coach Notes
                  </label>
                  <input
                    maxLength={400}
                    value={form.notes}
                    onChange={(e) => setForm({ ...form, notes: e.target.value })}
                    placeholder="Sparring weight class, grading goals..."
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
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
                  disabled={saving || programs.length === 0}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editingStudent ? 'Save Changes' : 'Enroll Student'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Delete Confirmation Modal */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <h3 className="text-base font-semibold text-slate-900">
              Remove Student from Roster?
            </h3>
            <p className="text-sm text-slate-600 mt-2">
              This removes <span className="font-semibold">{deleteTarget.studentName}</span> ({deleteTarget.rollNo}) from your active academy roster.
            </p>
            <div className="mt-5 flex items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleDeleteStudent}
                className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 cursor-pointer"
              >
                Remove Student
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Quick WhatsApp Message Modal */}
      {quickMessageStudent && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  WhatsApp Parent: {quickMessageStudent.parentName}
                </h3>
                <p className="text-xs text-slate-500 font-mono">
                  {quickMessageStudent.parentWhatsapp} · Student: {quickMessageStudent.studentName}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setQuickMessageStudent(null)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={5}
              value={quickMessageText}
              onChange={(e) => setQuickMessageText(e.target.value)}
              className="w-full p-3 text-sm border border-slate-200 rounded-lg focus:outline-none focus:ring-2 focus:ring-emerald-600/20"
            />

            <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(quickMessageText);
                  onToast('Message copied to clipboard.');
                }}
                className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
              >
                Copy Text
              </button>
              <a
                href={buildWhatsappLink(quickMessageStudent.parentWhatsapp, quickMessageText)}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  void logWhatsappMessage({
                    ownerId,
                    studentId: quickMessageStudent.id,
                    recipientName: quickMessageStudent.parentName,
                    recipientPhone: quickMessageStudent.parentWhatsapp,
                    direction: 'outbound',
                    category: 'custom',
                    messageText: quickMessageText,
                    deliveryMode: 'whatsapp_link',
                    status: 'sent',
                  });
                  onToast(`Logged WhatsApp message for ${quickMessageStudent.parentName}.`);
                  setQuickMessageStudent(null);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
              >
                <MessageCircle className="w-4 h-4" />
                Open in WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}

      {/* Athlete 360° Progress Card Modal */}
      {profileStudent && profileData && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6 space-y-5">
            <div className="flex items-start justify-between border-b border-slate-200 pb-4">
              <div>
                <div className="text-xs font-mono text-slate-500">
                  {profileStudent.rollNo} · {profileStudent.status.toUpperCase()}
                </div>
                <h3 className="text-xl font-bold text-slate-900 mt-0.5">
                  {profileStudent.studentName}
                </h3>
                <p className="text-xs text-slate-600 mt-0.5">
                  Parent: {profileStudent.parentName} ({profileStudent.parentWhatsapp})
                </p>
              </div>
              <button
                type="button"
                onClick={() => setProfileStudent(null)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <div className="border border-slate-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                  <span>Attendance Rate</span>
                  <CalendarCheck className="w-4 h-4 text-slate-400" />
                </div>
                <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                  {profileData.ratePct}%
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  {profileData.presentCount} present · {profileData.absentCount} absent
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                  <span>Fee Ledger</span>
                  <Receipt className="w-4 h-4 text-slate-400" />
                </div>
                <div
                  className={`text-2xl font-bold font-mono tabular-nums ${
                    profileData.openBalance > 0 ? 'text-red-600' : 'text-emerald-700'
                  }`}
                >
                  PKR {profileData.openBalance.toLocaleString()}
                </div>
                <div className="text-xs text-slate-500 mt-1 tabular-nums">
                  Open dues · PKR {profileData.paidTotal.toLocaleString()} paid total
                </div>
              </div>

              <div className="border border-slate-200 rounded-lg p-4">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                  <span>Belt Progression</span>
                  <Award className="w-4 h-4 text-red-600" />
                </div>
                <div className="text-sm font-bold text-slate-900 mt-1">
                  {profileStudent.beltRank}
                </div>
                <div className="text-xs text-slate-500 mt-1">
                  Next: <span className="font-semibold text-slate-800">{profileData.nextBelt}</span>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="border border-slate-200 rounded-lg p-4">
                <div className="text-xs font-semibold text-slate-900 mb-2">
                  Recent Attendance Sessions
                </div>
                {profileData.stuAttendance.length === 0 ? (
                  <p className="text-xs text-slate-500">No attendance logged yet.</p>
                ) : (
                  <div className="space-y-1.5">
                    {profileData.stuAttendance.slice(0, 6).map((rec) => (
                      <div
                        key={rec.id}
                        className="flex items-center justify-between text-xs py-1 border-b border-slate-100 last:border-b-0"
                      >
                        <span className="font-mono text-slate-600">{rec.date}</span>
                        <span
                          className={`font-semibold uppercase text-[11px] ${
                            rec.status === 'present'
                              ? 'text-emerald-700'
                              : rec.status === 'absent'
                              ? 'text-red-600'
                              : 'text-amber-700'
                          }`}
                        >
                          {rec.status}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              <div className="border border-slate-200 rounded-lg p-4">
                <div className="text-xs font-semibold text-slate-900 mb-2">
                  Training Batch &amp; Grading Info
                </div>
                <div className="space-y-1.5 text-xs text-slate-600">
                  <div>
                    <span className="text-slate-400">Batch:</span>{' '}
                    <span className="font-medium text-slate-900">
                      {profileStudent.programName}
                    </span>
                  </div>
                  {profileData.prog && (
                    <>
                      <div>
                        <span className="text-slate-400">Schedule:</span>{' '}
                        <span className="font-mono text-slate-800">
                          {profileData.prog.days} · {profileData.prog.timeSlot}
                        </span>
                      </div>
                      <div>
                        <span className="text-slate-400">Coach:</span>{' '}
                        {profileData.prog.coachName}
                      </div>
                    </>
                  )}
                  {profileData.matchingTest && (
                    <div className="pt-2 border-t border-slate-100 text-slate-800">
                      Eligible for <span className="font-semibold">{profileData.matchingTest.title}</span> on{' '}
                      <span className="font-mono">{profileData.matchingTest.testDate}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-3 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(profileData.progressReportMsg);
                  onToast('Copied parent progress report.');
                }}
                className="px-4 py-2 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Copy Report
              </button>
              <a
                href={buildWhatsappLink(
                  profileStudent.parentWhatsapp,
                  profileData.progressReportMsg
                )}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  void logWhatsappMessage({
                    ownerId,
                    studentId: profileStudent.id,
                    recipientName: profileStudent.parentName,
                    recipientPhone: profileStudent.parentWhatsapp,
                    direction: 'outbound',
                    category: 'custom',
                    messageText: profileData.progressReportMsg,
                    deliveryMode: 'whatsapp_link',
                    status: 'sent',
                  });
                  onToast(`Logged progress report for ${profileStudent.parentName}.`);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
              >
                <MessageCircle className="w-4 h-4" />
                Send Parent Progress Report on WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
