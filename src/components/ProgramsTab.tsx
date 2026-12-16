import React, { useState } from 'react';
import { Plus, Pencil, Trash2, Clock, MessageCircle, X } from 'lucide-react';
import {
  collection,
  addDoc,
  updateDoc,
  deleteDoc,
  doc,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { TrainingProgram, Student, ProgramStatus } from '../types/academy';
import { buildWhatsappLink, logWhatsappMessage } from '../lib/whatsapp';

interface ProgramsTabProps {
  ownerId: string;
  programs: TrainingProgram[];
  students: Student[];
  onToast: (msg: string) => void;
}

export const ProgramsTab: React.FC<ProgramsTabProps> = ({
  ownerId,
  programs,
  students,
  onToast,
}) => {
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<TrainingProgram | null>(null);
  const [saving, setSaving] = useState(false);
  const [shareProgram, setShareProgram] = useState<TrainingProgram | null>(null);
  const [customNotice, setCustomNotice] = useState('');

  const [form, setForm] = useState({
    name: '',
    ageGroup: '',
    beltLevels: '',
    days: '',
    timeSlot: '',
    coachName: '',
    matArea: '',
    curriculumFocus: '',
    status: 'active' as ProgramStatus,
  });

  const openAdd = () => {
    setEditing(null);
    setForm({
      name: '',
      ageGroup: 'Ages 8 - 14',
      beltLevels: 'White to Red Belt',
      days: 'Mon / Wed / Fri',
      timeSlot: '5:00 PM - 6:15 PM',
      coachName: 'Master Mehraj Aslam',
      matArea: 'Main Dojang Mat',
      curriculumFocus: '',
      status: 'active',
    });
    setModalOpen(true);
  };

  const openEdit = (p: TrainingProgram) => {
    setEditing(p);
    setForm({
      name: p.name,
      ageGroup: p.ageGroup,
      beltLevels: p.beltLevels,
      days: p.days,
      timeSlot: p.timeSlot,
      coachName: p.coachName,
      matArea: p.matArea,
      curriculumFocus: p.curriculumFocus,
      status: p.status,
    });
    setModalOpen(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    try {
      const payload = {
        name: form.name.trim().slice(0, 120),
        ageGroup: form.ageGroup.trim().slice(0, 80),
        beltLevels: form.beltLevels.trim().slice(0, 120),
        days: form.days.trim().slice(0, 100),
        timeSlot: form.timeSlot.trim().slice(0, 80),
        coachName: form.coachName.trim().slice(0, 100),
        matArea: form.matArea.trim().slice(0, 80),
        curriculumFocus: form.curriculumFocus.trim().slice(0, 600),
        status: form.status,
      };

      if (editing) {
        try {
          await updateDoc(doc(db, 'trainingPrograms', editing.id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `trainingPrograms/${editing.id}`);
        }
        onToast(`Updated program ${payload.name}.`);
      } else {
        try {
          await addDoc(collection(db, 'trainingPrograms'), {
            ownerId,
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'trainingPrograms');
        }
        onToast(`Created training program ${payload.name}.`);
      }
      setModalOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (p: TrainingProgram) => {
    const enrolled = students.filter((s) => s.programId === p.id).length;
    if (enrolled > 0) {
      onToast(`Cannot delete ${p.name}: ${enrolled} students are still assigned to this batch.`);
      return;
    }
    try {
      await deleteDoc(doc(db, 'trainingPrograms', p.id));
      onToast(`Deleted training program ${p.name}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `trainingPrograms/${p.id}`);
    }
  };

  const openShareModal = (p: TrainingProgram) => {
    setShareProgram(p);
    setCustomNotice(
      `Assalam o Alaikum, schedule update from Pak & World Strikers TKD Academy for ${p.name}:\nDays: ${p.days}\nTime: ${p.timeSlot}\nCoach: ${p.coachName} (${p.matArea})\nTraining Focus: ${p.curriculumFocus}`
    );
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
        <div>
          <h2 className="text-base font-semibold text-slate-900">
            Training Timings &amp; Curriculum Programs
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Schedules saved here power both WhatsApp reminders and automated parent/athlete replies.
          </p>
        </div>
        <button
          type="button"
          onClick={openAdd}
          className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 cursor-pointer whitespace-nowrap shrink-0"
        >
          <Plus className="w-4 h-4" />
          Add Training Program
        </button>
      </div>

      {programs.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-12 text-center">
          <h3 className="text-base font-semibold text-slate-900">No training programs yet</h3>
          <p className="text-sm text-slate-500 mt-1 mb-5">
            Define your Taekwondo batches, timings, coaches, and curriculum focus.
          </p>
          <button
            type="button"
            onClick={openAdd}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 cursor-pointer"
          >
            <Plus className="w-4 h-4" />
            Create First Program
          </button>
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {programs.map((p) => {
            const batchStudents = students.filter(
              (s) => s.programId === p.id && s.status === 'active'
            );
            return (
              <div
                key={p.id}
                className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col justify-between gap-5"
              >
                <div>
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">{p.name}</h3>
                      <div className="text-xs text-slate-500 mt-1">
                        {p.ageGroup} · {p.beltLevels}
                      </div>
                    </div>
                    <span
                      className={`text-xs font-medium capitalize shrink-0 ${
                        p.status === 'active' ? 'text-emerald-700' : 'text-slate-400'
                      }`}
                    >
                      {p.status}
                    </span>
                  </div>

                  <div className="mt-4 py-3 border-y border-slate-100 grid grid-cols-2 gap-3 text-xs">
                    <div>
                      <div className="text-slate-500">Training Days</div>
                      <div className="font-medium text-slate-900 mt-0.5">{p.days}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Time Slot</div>
                      <div className="font-mono font-medium text-slate-900 mt-0.5 inline-flex items-center gap-1">
                        <Clock className="w-3.5 h-3.5 text-slate-400" />
                        {p.timeSlot}
                      </div>
                    </div>
                    <div>
                      <div className="text-slate-500">Coach</div>
                      <div className="font-medium text-slate-900 mt-0.5">{p.coachName}</div>
                    </div>
                    <div>
                      <div className="text-slate-500">Dojang Area</div>
                      <div className="font-medium text-slate-900 mt-0.5">{p.matArea}</div>
                    </div>
                  </div>

                  <p className="text-sm text-slate-600 mt-4 leading-relaxed">
                    {p.curriculumFocus}
                  </p>
                </div>

                <div className="flex items-center justify-between pt-2">
                  <span className="text-xs font-mono tabular-nums text-slate-500">
                    {batchStudents.length} active athletes
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => openShareModal(p)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 cursor-pointer"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                      Broadcast Schedule
                    </button>
                    <button
                      type="button"
                      onClick={() => openEdit(p)}
                      title="Edit Program"
                      className="p-2 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
                    >
                      <Pencil className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleDelete(p)}
                      title="Delete Program"
                      className="p-2 rounded-md text-red-600 hover:bg-red-50 cursor-pointer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Add / Edit Program Modal */}
      {modalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-5">
              <h3 className="text-lg font-semibold text-slate-900">
                {editing ? 'Edit Training Program' : 'Create Training Program'}
              </h3>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSave} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Program / Batch Name *
                </label>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={form.name}
                  onChange={(e) => setForm({ ...form, name: e.target.value })}
                  placeholder="e.g. Junior Cadets Kyorugi"
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Age Group *
                  </label>
                  <input
                    required
                    maxLength={80}
                    value={form.ageGroup}
                    onChange={(e) => setForm({ ...form, ageGroup: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Belt Eligibility *
                  </label>
                  <input
                    required
                    maxLength={120}
                    value={form.beltLevels}
                    onChange={(e) => setForm({ ...form, beltLevels: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Training Days *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={form.days}
                    onChange={(e) => setForm({ ...form, days: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Time Slot *
                  </label>
                  <input
                    required
                    maxLength={80}
                    value={form.timeSlot}
                    onChange={(e) => setForm({ ...form, timeSlot: e.target.value })}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Lead Coach *
                  </label>
                  <input
                    required
                    maxLength={100}
                    value={form.coachName}
                    onChange={(e) => setForm({ ...form, coachName: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Mat / Hall *
                  </label>
                  <input
                    required
                    maxLength={80}
                    value={form.matArea}
                    onChange={(e) => setForm({ ...form, matArea: e.target.value })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Status
                  </label>
                  <select
                    value={form.status}
                    onChange={(e) => setForm({ ...form, status: e.target.value as ProgramStatus })}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="active">Active</option>
                    <option value="archived">Archived</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Curriculum &amp; Training Focus *
                </label>
                <textarea
                  required
                  minLength={2}
                  maxLength={600}
                  rows={3}
                  value={form.curriculumFocus}
                  onChange={(e) => setForm({ ...form, curriculumFocus: e.target.value })}
                  placeholder="Drills, Poomsae forms, Kyorugi footwork, conditioning..."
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
                  disabled={saving}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                >
                  {saving ? 'Saving...' : editing ? 'Save Changes' : 'Create Program'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Broadcast Schedule Modal */}
      {shareProgram && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Broadcast Schedule: {shareProgram.name}
                </h3>
                <p className="text-xs text-slate-500">
                  Edit the notice below and send to parents/athletes in this batch via WhatsApp.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShareProgram(null)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={5}
              value={customNotice}
              onChange={(e) => setCustomNotice(e.target.value)}
              className="w-full p-3 text-sm border border-slate-200 rounded-lg mb-4"
            />

            <div className="flex items-center justify-between mb-3">
              <span className="text-xs font-semibold text-slate-700">
                Enrolled Batch Recipients
              </span>
              <button
                type="button"
                onClick={() => {
                  navigator.clipboard.writeText(customNotice);
                  onToast('Schedule notice copied for WhatsApp Broadcast List.');
                }}
                className="text-xs font-medium text-red-600 hover:text-red-700 cursor-pointer"
              >
                Copy Notice for Broadcast Group
              </button>
            </div>

            <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg max-h-60 overflow-y-auto">
              {students
                .filter((s) => s.programId === shareProgram.id && s.status === 'active')
                .map((s) => (
                  <div
                    key={s.id}
                    className="px-4 py-2.5 flex items-center justify-between gap-3 text-sm"
                  >
                    <div>
                      <div className="font-medium text-slate-900">{s.studentName}</div>
                      <div className="text-xs text-slate-500 font-mono">
                        {s.parentName} · {s.parentWhatsapp}
                      </div>
                    </div>
                    <a
                      href={buildWhatsappLink(s.parentWhatsapp, customNotice)}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        void logWhatsappMessage({
                          ownerId,
                          studentId: s.id,
                          recipientName: s.parentName,
                          recipientPhone: s.parentWhatsapp,
                          direction: 'outbound',
                          category: 'training_time',
                          messageText: customNotice,
                          deliveryMode: 'whatsapp_link',
                          status: 'sent',
                        });
                      }}
                      className="px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 whitespace-nowrap"
                    >
                      Send WhatsApp
                    </a>
                  </div>
                ))}
              {students.filter((s) => s.programId === shareProgram.id && s.status === 'active')
                .length === 0 && (
                <div className="p-6 text-center text-xs text-slate-500">
                  No active students enrolled in this batch yet.
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
