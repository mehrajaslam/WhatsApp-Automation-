import React, { useState, useMemo } from 'react';
import {
  BellRing,
  MessageSquareText,
  History,
  Plus,
  Pencil,
  Trash2,
  Send,
  Copy,
  Sparkles,
  X,
  ExternalLink,
  Check,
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
  type Student,
  type TrainingProgram,
  type AttendanceRecord,
  type FeeVoucher,
  type BeltPromotionTest,
  type ReminderRule,
  type ReminderCategory,
  type TargetAudience,
  type MessageLog,
} from '../types/academy';
import {
  buildWhatsappLink,
  logWhatsappMessage,
  renderTemplatePlaceholders,
  sendViaServerOrFallback,
} from '../lib/whatsapp';

interface WhatsAppAutomationTabProps {
  ownerId: string;
  students: Student[];
  programs: TrainingProgram[];
  attendance: AttendanceRecord[];
  vouchers: FeeVoucher[];
  beltTests: BeltPromotionTest[];
  reminderRules: ReminderRule[];
  messageLogs: MessageLog[];
  whatsappCloudConfigured: boolean;
  onToast: (msg: string) => void;
}

type SubView = 'reminders' | 'reply_desk' | 'logs';

const PLACEHOLDER_TOKENS = [
  '{{parentName}}',
  '{{studentName}}',
  '{{rollNo}}',
  '{{belt}}',
  '{{batch}}',
  '{{trainingDays}}',
  '{{trainingTime}}',
  '{{programFocus}}',
  '{{voucherNo}}',
  '{{amount}}',
  '{{dueDate}}',
  '{{attendanceDate}}',
  '{{status}}',
];

export const WhatsAppAutomationTab: React.FC<WhatsAppAutomationTabProps> = ({
  ownerId,
  students,
  programs,
  attendance,
  vouchers,
  beltTests,
  reminderRules,
  messageLogs,
  whatsappCloudConfigured,
  onToast,
}) => {
  const [subView, setSubView] = useState<SubView>('reminders');

  // --- Sub-view 1: Custom Reminders State ---
  const [selectedRuleId, setSelectedRuleId] = useState<string>(
    reminderRules[0]?.id || ''
  );
  const [audienceFilter, setAudienceFilter] = useState<
    'all_active' | 'unpaid_vouchers' | 'absent_today'
  >('all_active');
  const [batchTargetFilter, setBatchTargetFilter] = useState('all');
  const [beltTargetFilter, setBeltTargetFilter] = useState('all');
  const [dispatchedIds, setDispatchedIds] = useState<Record<string, boolean>>({});
  const [bulkSendingQueue, setBulkSendingQueue] = useState(false);
  const [ruleModalOpen, setRuleModalOpen] = useState(false);
  const [editingRule, setEditingRule] = useState<ReminderRule | null>(null);
  const [savingRule, setSavingRule] = useState(false);
  const [aiGoal, setAiGoal] = useState('');
  const [aiLanguage, setAiLanguage] = useState('English');
  const [draftingAi, setDraftingAi] = useState(false);

  const [ruleForm, setRuleForm] = useState({
    title: '',
    category: 'training_time' as ReminderCategory,
    triggerTiming: '',
    targetAudience: 'both' as TargetAudience,
    templateText: '',
    isEnabled: true,
  });

  // --- Sub-view 2: Parent & Athlete Reply Desk State ---
  const [selectedStudentId, setSelectedStudentId] = useState<string>(
    students[0]?.id || ''
  );
  const [customSenderName, setCustomSenderName] = useState('');
  const [customSenderPhone, setCustomSenderPhone] = useState('');
  const [incomingMsg, setIncomingMsg] = useState(
    'Assalam o Alaikum, what time is training today and what is the fee voucher status?'
  );
  const [langPref, setLangPref] = useState<'auto' | 'english' | 'roman_urdu'>('auto');
  const [generatingReply, setGeneratingReply] = useState(false);
  const [replyResult, setReplyResult] = useState<{
    replyText: string;
    detectedIntent: string;
    languageUsed: string;
    coachNote: string;
  } | null>(null);
  const [replyError, setReplyError] = useState<string | null>(null);
  const [sendingCloud, setSendingCloud] = useState(false);

  const activeRule = useMemo(
    () =>
      reminderRules.find((r) => r.id === selectedRuleId) ||
      reminderRules[0] ||
      null,
    [reminderRules, selectedRuleId]
  );

  const today = new Date().toISOString().slice(0, 10);

  const dispatchTargets = useMemo(() => {
    let list = students.filter((s) => s.status === 'active');
    if (batchTargetFilter !== 'all') {
      list = list.filter((s) => s.programId === batchTargetFilter);
    }
    if (beltTargetFilter !== 'all') {
      list = list.filter((s) => s.beltRank === beltTargetFilter);
    }
    if (audienceFilter === 'unpaid_vouchers') {
      const unpaidIds = new Set(
        vouchers
          .filter((v) => v.status === 'pending' || v.status === 'overdue')
          .map((v) => v.studentId)
      );
      list = list.filter((s) => unpaidIds.has(s.id));
    } else if (audienceFilter === 'absent_today') {
      const absentIds = new Set(
        attendance
          .filter((a) => a.date === today && (a.status === 'absent' || a.status === 'late'))
          .map((a) => a.studentId)
      );
      list = list.filter((s) => absentIds.has(s.id));
    }
    return list;
  }, [
    students,
    vouchers,
    attendance,
    audienceFilter,
    batchTargetFilter,
    beltTargetFilter,
    today,
  ]);

  const openAddRule = () => {
    setEditingRule(null);
    setAiGoal('');
    setRuleForm({
      title: '',
      category: 'custom',
      triggerTiming: 'Manual or Scheduled',
      targetAudience: 'both',
      templateText:
        'Assalam o Alaikum {{parentName}}, reminder from Pak & World Strikers TKD Academy for {{studentName}} ({{batch}} · {{trainingTime}}).',
      isEnabled: true,
    });
    setRuleModalOpen(true);
  };

  const openEditRule = (rule: ReminderRule) => {
    setEditingRule(rule);
    setAiGoal('');
    setRuleForm({
      title: rule.title,
      category: rule.category,
      triggerTiming: rule.triggerTiming,
      targetAudience: rule.targetAudience,
      templateText: rule.templateText,
      isEnabled: rule.isEnabled,
    });
    setRuleModalOpen(true);
  };

  const handleDraftWithAi = async () => {
    if (!aiGoal.trim()) {
      onToast('Describe what this reminder should say first.');
      return;
    }
    setDraftingAi(true);
    try {
      const res = await fetch('/api/whatsapp/draft-reminder', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          category: ruleForm.category,
          goal: aiGoal,
          language: aiLanguage,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        onToast(data.error || 'Could not generate reminder template.');
        return;
      }
      setRuleForm((prev) => ({
        ...prev,
        title: data.title || prev.title,
        triggerTiming: data.triggerTiming || prev.triggerTiming,
        templateText: data.templateText || prev.templateText,
      }));
      onToast('Drafted custom reminder template.');
    } catch {
      onToast('Network error contacting reminder drafter.');
    } finally {
      setDraftingAi(false);
    }
  };

  const handleSaveRule = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingRule(true);
    try {
      const payload = {
        title: ruleForm.title.trim().slice(0, 120),
        category: ruleForm.category,
        triggerTiming: ruleForm.triggerTiming.trim().slice(0, 120),
        targetAudience: ruleForm.targetAudience,
        templateText: ruleForm.templateText.trim().slice(0, 1200),
        isEnabled: ruleForm.isEnabled,
      };
      if (editingRule) {
        try {
          await updateDoc(doc(db, 'reminderRules', editingRule.id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
        } catch (err) {
          handleFirestoreError(err, OperationType.UPDATE, `reminderRules/${editingRule.id}`);
        }
        onToast(`Updated reminder rule "${payload.title}".`);
      } else {
        try {
          const ref = await addDoc(collection(db, 'reminderRules'), {
            ownerId,
            ...payload,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          setSelectedRuleId(ref.id);
        } catch (err) {
          handleFirestoreError(err, OperationType.CREATE, 'reminderRules');
        }
        onToast(`Created reminder rule "${payload.title}".`);
      }
      setRuleModalOpen(false);
    } finally {
      setSavingRule(false);
    }
  };

  const handleToggleRule = async (rule: ReminderRule) => {
    try {
      await updateDoc(doc(db, 'reminderRules', rule.id), {
        isEnabled: !rule.isEnabled,
        updatedAt: serverTimestamp(),
      });
      onToast(`${rule.title} ${!rule.isEnabled ? 'enabled' : 'paused'}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `reminderRules/${rule.id}`);
    }
  };

  const handleDeleteRule = async (rule: ReminderRule) => {
    try {
      await deleteDoc(doc(db, 'reminderRules', rule.id));
      onToast(`Deleted reminder rule "${rule.title}".`);
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `reminderRules/${rule.id}`);
    }
  };

  const getStudentContext = (student: Student) => {
    const program = programs.find((p) => p.id === student.programId) || null;
    const voucher =
      vouchers.find(
        (v) => v.studentId === student.id && (v.status === 'overdue' || v.status === 'pending')
      ) ||
      vouchers.find((v) => v.studentId === student.id) ||
      null;
    const att =
      attendance.find((a) => a.studentId === student.id && a.date === today) || null;
    return { program, voucher, att };
  };

  const handleSendViaCloudOrLog = async (
    student: Student,
    recipientName: string,
    recipientPhone: string,
    messageText: string,
    category: 'training_time' | 'fee_voucher' | 'attendance_alert' | 'belt_test' | 'custom' | 'auto_reply'
  ) => {
    const result = await sendViaServerOrFallback(recipientPhone, messageText);
    await logWhatsappMessage({
      ownerId,
      studentId: student.id,
      recipientName,
      recipientPhone,
      direction: 'outbound',
      category,
      messageText,
      deliveryMode: result.deliveredVia,
      status: 'sent',
    });
    setDispatchedIds((prev) => ({ ...prev, [student.id]: true }));
    if (result.deliveredVia === 'cloud_api') {
      onToast(`Sent via WhatsApp Cloud API to ${recipientName}.`);
    } else {
      onToast(`Logged message for ${recipientName}.`);
    }
  };

  const handleBulkCloudDispatch = async () => {
    if (!activeRule || dispatchTargets.length === 0) return;
    setBulkSendingQueue(true);
    try {
      let count = 0;
      const msgCategory =
        activeRule.category === 'program_update'
          ? 'training_time'
          : activeRule.category;
      for (const stu of dispatchTargets) {
        if (dispatchedIds[stu.id]) continue;
        const ctx = getStudentContext(stu);
        const rendered = renderTemplatePlaceholders(activeRule.templateText, {
          student: stu,
          program: ctx.program,
          voucher: ctx.voucher,
          attendance: ctx.att,
        });
        const targetPhone =
          activeRule.targetAudience === 'athletes' && stu.athleteWhatsapp
            ? stu.athleteWhatsapp
            : stu.parentWhatsapp;
        const targetName =
          activeRule.targetAudience === 'athletes' && stu.athleteWhatsapp
            ? stu.studentName
            : stu.parentName;

        const res = await sendViaServerOrFallback(targetPhone, rendered);
        await logWhatsappMessage({
          ownerId,
          studentId: stu.id,
          recipientName: targetName,
          recipientPhone: targetPhone,
          direction: 'outbound',
          category: msgCategory,
          messageText: rendered,
          deliveryMode: res.deliveredVia,
          status: 'sent',
        });
        setDispatchedIds((prev) => ({ ...prev, [stu.id]: true }));
        count += 1;
      }
      onToast(
        count > 0
          ? `Dispatched & logged ${count} personalized WhatsApp messages.`
          : 'All filtered recipients were already dispatched in this session.'
      );
    } finally {
      setBulkSendingQueue(false);
    }
  };

  const handleCopyAllPersonalized = () => {
    if (!activeRule || dispatchTargets.length === 0) return;
    const bundle = dispatchTargets
      .map((stu) => {
        const ctx = getStudentContext(stu);
        const rendered = renderTemplatePlaceholders(activeRule.templateText, {
          student: stu,
          program: ctx.program,
          voucher: ctx.voucher,
          attendance: ctx.att,
        });
        return `${stu.studentName} (${stu.parentWhatsapp}):\n${rendered}`;
      })
      .join('\n\n---\n\n');
    navigator.clipboard.writeText(bundle);
    onToast(`Copied ${dispatchTargets.length} personalized messages.`);
  };

  // --- Reply Desk Handlers ---
  const matchedStudent = useMemo(
    () => students.find((s) => s.id === selectedStudentId) || null,
    [students, selectedStudentId]
  );

  const handleGenerateAutoReply = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!incomingMsg.trim()) return;

    setGeneratingReply(true);
    setReplyError(null);

    const ctx = matchedStudent ? getStudentContext(matchedStudent) : null;
    const senderName =
      customSenderName.trim() || matchedStudent?.parentName || 'Parent / Athlete';
    const senderPhone =
      customSenderPhone.trim() || matchedStudent?.parentWhatsapp || '';

    try {
      const res = await fetch('/api/whatsapp/auto-reply', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          incomingMessage: incomingMsg,
          senderName,
          senderPhone,
          languagePreference: langPref,
          academyContext: {
            academyName: 'Pak & World Strikers Taekwondo Academy',
            student: matchedStudent
              ? {
                  rollNo: matchedStudent.rollNo,
                  studentName: matchedStudent.studentName,
                  parentName: matchedStudent.parentName,
                  beltRank: matchedStudent.beltRank,
                  programName: matchedStudent.programName,
                  monthlyFee: matchedStudent.monthlyFee,
                  status: matchedStudent.status,
                }
              : null,
            studentProgram: ctx?.program
              ? {
                  name: ctx.program.name,
                  days: ctx.program.days,
                  timeSlot: ctx.program.timeSlot,
                  coachName: ctx.program.coachName,
                  matArea: ctx.program.matArea,
                  curriculumFocus: ctx.program.curriculumFocus,
                  beltLevels: ctx.program.beltLevels,
                }
              : null,
            latestVoucher: ctx?.voucher
              ? {
                  voucherNo: ctx.voucher.voucherNo,
                  billingMonth: ctx.voucher.billingMonth,
                  amount: ctx.voucher.amount,
                  dueDate: ctx.voucher.dueDate,
                  status: ctx.voucher.status,
                  paymentMethod: ctx.voucher.paymentMethod,
                }
              : null,
            recentAttendance: matchedStudent
              ? attendance
                  .filter((a) => a.studentId === matchedStudent.id)
                  .slice(0, 5)
                  .map((a) => ({ date: a.date, status: a.status }))
              : [],
            allPrograms: programs.map((p) => ({
              name: p.name,
              ageGroup: p.ageGroup,
              beltLevels: p.beltLevels,
              days: p.days,
              timeSlot: p.timeSlot,
              coachName: p.coachName,
              matArea: p.matArea,
              curriculumFocus: p.curriculumFocus,
            })),
            upcomingBeltTests: beltTests
              .filter((t) => t.status === 'scheduled')
              .map((t) => ({
                title: t.title,
                testDate: t.testDate,
                testTime: t.testTime,
                venue: t.venue,
                examinerName: t.examinerName,
                eligibleBelts: t.eligibleBelts,
                gradingFee: t.gradingFee,
                requirementsSummary: t.requirementsSummary,
                status: t.status,
              })),
          },
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setReplyError(data.error || 'Failed to generate WhatsApp reply.');
        return;
      }
      setReplyResult(data);
    } catch {
      setReplyError('Network error reaching the WhatsApp reply server.');
    } finally {
      setGeneratingReply(false);
    }
  };

  const handleDispatchReply = async () => {
    if (!replyResult?.replyText) return;
    const targetName =
      customSenderName.trim() || matchedStudent?.parentName || 'Parent / Athlete';
    const targetPhone =
      customSenderPhone.trim() || matchedStudent?.parentWhatsapp || '';

    setSendingCloud(true);
    try {
      await logWhatsappMessage({
        ownerId,
        studentId: matchedStudent?.id || '',
        recipientName: targetName,
        recipientPhone: targetPhone || 'simulator',
        direction: 'inbound',
        category: 'auto_reply',
        messageText: incomingMsg,
        deliveryMode: whatsappCloudConfigured ? 'cloud_api' : 'simulator',
        status: 'replied',
      });

      if (targetPhone) {
        const res = await sendViaServerOrFallback(targetPhone, replyResult.replyText);
        await logWhatsappMessage({
          ownerId,
          studentId: matchedStudent?.id || '',
          recipientName: targetName,
          recipientPhone: targetPhone,
          direction: 'outbound',
          category: 'auto_reply',
          messageText: replyResult.replyText,
          deliveryMode: res.deliveredVia,
          status: 'sent',
        });
        onToast(
          res.deliveredVia === 'cloud_api'
            ? `Auto-reply sent via WhatsApp Cloud API to ${targetName}.`
            : `Reply logged. Click Open in WhatsApp to send directly to ${targetName}.`
        );
      } else {
        await logWhatsappMessage({
          ownerId,
          studentId: matchedStudent?.id || '',
          recipientName: targetName,
          recipientPhone: 'simulator',
          direction: 'outbound',
          category: 'auto_reply',
          messageText: replyResult.replyText,
          deliveryMode: 'simulator',
          status: 'sent',
        });
        onToast('Reply conversation logged.');
      }
    } finally {
      setSendingCloud(false);
    }
  };

  const webhookUrl =
    typeof window !== 'undefined'
      ? `${window.location.origin}/api/whatsapp/webhook`
      : '/api/whatsapp/webhook';

  return (
    <div className="space-y-6">
      {/* Sub-navigation Tabs */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
        <div className="inline-flex items-center gap-1 p-1 bg-slate-100 rounded-lg self-start">
          <button
            type="button"
            onClick={() => setSubView('reminders')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              subView === 'reminders'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <BellRing className="w-3.5 h-3.5" />
            Custom Reminders
          </button>
          <button
            type="button"
            onClick={() => setSubView('reply_desk')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              subView === 'reply_desk'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <MessageSquareText className="w-3.5 h-3.5" />
            Parent &amp; Athlete Reply Desk
          </button>
          <button
            type="button"
            onClick={() => setSubView('logs')}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
              subView === 'logs'
                ? 'bg-white text-slate-900 shadow-xs'
                : 'text-slate-600 hover:text-slate-900'
            }`}
          >
            <History className="w-3.5 h-3.5" />
            WhatsApp Log ({messageLogs.length})
          </button>
        </div>

        <div className="text-xs text-slate-500">
          Delivery Mode:{' '}
          <span className="font-semibold text-slate-800">
            {whatsappCloudConfigured
              ? 'WhatsApp Cloud API + Direct Links'
              : 'Direct WhatsApp Links (wa.me) & AI Desk'}
          </span>
        </div>
      </div>

      {/* SUB-VIEW 1: CUSTOM REMINDERS */}
      {subView === 'reminders' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Rules Library */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl">
            <div className="px-5 py-4 border-b border-slate-100 flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Custom Reminder Rules
                </h3>
                <p className="text-xs text-slate-500">
                  Select a rule to preview &amp; send personalized messages
                </p>
              </div>
              <button
                type="button"
                onClick={openAddRule}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-red-600 text-white text-xs font-medium hover:bg-red-700 cursor-pointer whitespace-nowrap"
              >
                <Plus className="w-3.5 h-3.5" />
                New Rule
              </button>
            </div>

            {reminderRules.length === 0 ? (
              <div className="p-8 text-center text-sm text-slate-500">
                No custom reminder rules yet. Create one for training timings, fee vouchers, or belt grading.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {reminderRules.map((rule) => {
                  const isSelected = activeRule?.id === rule.id;
                  return (
                    <div
                      key={rule.id}
                      onClick={() => setSelectedRuleId(rule.id)}
                      className={`p-4 cursor-pointer transition-colors ${
                        isSelected ? 'bg-slate-50' : 'hover:bg-slate-50/50'
                      }`}
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div>
                          <div className="text-sm font-semibold text-slate-900">
                            {rule.title}
                          </div>
                          <div className="text-xs text-slate-500 mt-0.5">
                            {rule.triggerTiming} · Audience: {rule.targetAudience}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleRule(rule);
                          }}
                          className={`px-2.5 py-1 rounded-md text-xs font-medium cursor-pointer shrink-0 ${
                            rule.isEnabled
                              ? 'bg-emerald-50 text-emerald-700 border border-emerald-200'
                              : 'bg-slate-100 text-slate-500 border border-slate-200'
                          }`}
                        >
                          {rule.isEnabled ? 'Active' : 'Paused'}
                        </button>
                      </div>

                      <p className="text-xs text-slate-600 mt-2 line-clamp-2">
                        {rule.templateText}
                      </p>

                      <div className="mt-3 flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            openEditRule(rule);
                          }}
                          className="p-1.5 rounded text-slate-500 hover:bg-slate-200/60 cursor-pointer"
                          title="Edit rule"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleDeleteRule(rule);
                          }}
                          className="p-1.5 rounded text-red-600 hover:bg-red-50 cursor-pointer"
                          title="Delete rule"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {/* Personalized Dispatch Queue */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl">
            <div className="px-5 py-4 border-b border-slate-100 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                <div>
                  <h3 className="text-base font-semibold text-slate-900">
                    Personalized WhatsApp Queue ({dispatchTargets.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    {activeRule ? `Using template: ${activeRule.title}` : 'Select or create a reminder rule'}
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {activeRule && dispatchTargets.length > 0 && (
                    <>
                      <button
                        type="button"
                        onClick={handleCopyAllPersonalized}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                        Copy All
                      </button>
                      {whatsappCloudConfigured && (
                        <button
                          type="button"
                          onClick={handleBulkCloudDispatch}
                          disabled={bulkSendingQueue}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                        >
                          <Send className="w-3.5 h-3.5" />
                          {bulkSendingQueue ? 'Sending...' : 'Send All Cloud API'}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                <select
                  value={audienceFilter}
                  onChange={(e) =>
                    setAudienceFilter(
                      e.target.value as 'all_active' | 'unpaid_vouchers' | 'absent_today'
                    )
                  }
                  aria-label="Filter dispatch recipients"
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all_active">All Active Athletes</option>
                  <option value="unpaid_vouchers">Unpaid / Overdue Vouchers</option>
                  <option value="absent_today">Absent / Late Today</option>
                </select>
                <select
                  value={batchTargetFilter}
                  onChange={(e) => setBatchTargetFilter(e.target.value)}
                  aria-label="Filter by training batch"
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all">All Batches</option>
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name}
                    </option>
                  ))}
                </select>
                <select
                  value={beltTargetFilter}
                  onChange={(e) => setBeltTargetFilter(e.target.value)}
                  aria-label="Filter by belt rank"
                  className="px-3 py-1.5 text-xs border border-slate-200 rounded-lg bg-white"
                >
                  <option value="all">All Belt Ranks</option>
                  {BELT_RANKS.map((b) => (
                    <option key={b} value={b}>
                      {b}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {!activeRule || dispatchTargets.length === 0 ? (
              <div className="p-10 text-center text-sm text-slate-500">
                {!activeRule
                  ? 'Create a reminder rule on the left to generate personalized messages.'
                  : 'No students match this recipient filter.'}
              </div>
            ) : (
              <div className="divide-y divide-slate-100 max-h-[620px] overflow-y-auto">
                {dispatchTargets.map((stu) => {
                  const ctx = getStudentContext(stu);
                  const rendered = renderTemplatePlaceholders(activeRule.templateText, {
                    student: stu,
                    program: ctx.program,
                    voucher: ctx.voucher,
                    attendance: ctx.att,
                  });
                  const targetPhone =
                    activeRule.targetAudience === 'athletes' && stu.athleteWhatsapp
                      ? stu.athleteWhatsapp
                      : stu.parentWhatsapp;
                  const targetName =
                    activeRule.targetAudience === 'athletes' && stu.athleteWhatsapp
                      ? stu.studentName
                      : stu.parentName;
                  const msgCategory =
                    activeRule.category === 'program_update'
                      ? 'training_time'
                      : activeRule.category;

                  return (
                    <div key={stu.id} className="p-4 space-y-2.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                          <span>{stu.studentName}</span>
                          <span className="font-normal text-slate-500">
                            · To {targetName} ({targetPhone})
                          </span>
                          {dispatchedIds[stu.id] && (
                            <span className="inline-flex items-center gap-1 text-[11px] font-medium text-emerald-700">
                              <Check className="w-3.5 h-3.5" />
                              Dispatched
                            </span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              navigator.clipboard.writeText(rendered);
                              onToast(`Copied message for ${stu.studentName}.`);
                            }}
                            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-md border border-slate-200 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                          >
                            <Copy className="w-3.5 h-3.5" />
                            Copy
                          </button>

                          {whatsappCloudConfigured ? (
                            <button
                              type="button"
                              onClick={() =>
                                handleSendViaCloudOrLog(
                                  stu,
                                  targetName,
                                  targetPhone,
                                  rendered,
                                  msgCategory
                                )
                              }
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 cursor-pointer"
                            >
                              <Send className="w-3.5 h-3.5" />
                              Send API
                            </button>
                          ) : (
                            <a
                              href={buildWhatsappLink(targetPhone, rendered)}
                              target="_blank"
                              rel="noopener noreferrer"
                              onClick={() => {
                                setDispatchedIds((prev) => ({
                                  ...prev,
                                  [stu.id]: true,
                                }));
                                void logWhatsappMessage({
                                  ownerId,
                                  studentId: stu.id,
                                  recipientName: targetName,
                                  recipientPhone: targetPhone,
                                  direction: 'outbound',
                                  category: msgCategory,
                                  messageText: rendered,
                                  deliveryMode: 'whatsapp_link',
                                  status: 'sent',
                                });
                                onToast(`Logged WhatsApp dispatch for ${targetName}.`);
                              }}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              Send WhatsApp
                            </a>
                          )}
                        </div>
                      </div>
                      <p className="text-xs text-slate-600 bg-slate-50 border border-slate-200/70 rounded-lg p-3 leading-relaxed">
                        {rendered}
                      </p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-VIEW 2: PARENT & ATHLETE REPLY DESK */}
      {subView === 'reply_desk' && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Incoming Parent / Athlete Message
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Test or respond to WhatsApp queries grounded in live academy schedules, vouchers, and attendance.
              </p>
            </div>

            <form onSubmit={handleGenerateAutoReply} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Match Student Record
                </label>
                <select
                  value={selectedStudentId}
                  onChange={(e) => setSelectedStudentId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="">General Inquiry (No specific student)</option>
                  {students.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.studentName} ({s.rollNo}) — Parent: {s.parentName}
                    </option>
                  ))}
                </select>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Sender Name (Optional Override)
                  </label>
                  <input
                    value={customSenderName}
                    onChange={(e) => setCustomSenderName(e.target.value)}
                    placeholder={matchedStudent?.parentName || 'e.g. Tariq Mahmood'}
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Reply Language
                  </label>
                  <select
                    value={langPref}
                    onChange={(e) =>
                      setLangPref(e.target.value as 'auto' | 'english' | 'roman_urdu')
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="auto">Auto (Match Sender: English / Roman Urdu)</option>
                    <option value="english">English</option>
                    <option value="roman_urdu">Roman Urdu</option>
                  </select>
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1">
                  <label className="text-xs font-medium text-slate-700">
                    WhatsApp Question from Parent / Athlete
                  </label>
                </div>
                <textarea
                  rows={4}
                  required
                  value={incomingMsg}
                  onChange={(e) => setIncomingMsg(e.target.value)}
                  placeholder="Type what the parent or athlete asked on WhatsApp..."
                  className="w-full p-3 text-sm border border-slate-200 rounded-lg"
                />
                <div className="mt-2 flex flex-wrap gap-2">
                  {[
                    'What time is class today and what will they practice?',
                    'Assalam o Alaikum, hamara is month ka fee voucher kitna hai aur due date kya hai?',
                    'My child missed today, when is the next training batch?',
                  ].map((sample) => (
                    <button
                      key={sample}
                      type="button"
                      onClick={() => setIncomingMsg(sample)}
                      className="text-xs text-slate-600 bg-slate-100 hover:bg-slate-200 px-2.5 py-1 rounded-md transition-colors cursor-pointer text-left"
                    >
                      {sample}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="submit"
                disabled={generatingReply}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-lg bg-red-600 text-white text-sm font-semibold hover:bg-red-700 disabled:opacity-60 cursor-pointer"
              >
                <Sparkles className="w-4 h-4" />
                {generatingReply ? 'Generating Grounded Reply...' : 'Generate WhatsApp Auto-Reply'}
              </button>
            </form>

            {/* Webhook Configuration Helper */}
            <div className="pt-4 border-t border-slate-100">
              <div className="text-xs font-semibold text-slate-800 mb-1">
                Meta WhatsApp Cloud API Webhook Endpoint
              </div>
              <p className="text-xs text-slate-500 mb-2">
                Connect your WhatsApp Business number by pointing Meta Webhooks to this URL and adding your token secrets.
              </p>
              <div className="flex items-center gap-2">
                <input
                  readOnly
                  value={webhookUrl}
                  className="flex-1 px-3 py-1.5 text-xs font-mono bg-slate-50 border border-slate-200 rounded-lg text-slate-700"
                />
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(webhookUrl);
                    onToast('Webhook URL copied.');
                  }}
                  className="px-3 py-1.5 text-xs font-medium border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Copy
                </button>
              </div>
            </div>
          </div>

          {/* Generated Reply & Send Panel */}
          <div className="lg:col-span-6 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Generated WhatsApp Reply
                </h3>
                <p className="text-xs text-slate-500">
                  Review, edit if needed, and send to the parent or athlete
                </p>
              </div>
              {replyResult && (
                <span className="text-xs font-mono text-slate-600">
                  {replyResult.detectedIntent} · {replyResult.languageUsed}
                </span>
              )}
            </div>

            {replyError && (
              <div className="p-4 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {replyError}
              </div>
            )}

            {!replyResult ? (
              <div className="border border-dashed border-slate-200 rounded-xl p-10 text-center text-sm text-slate-500">
                Select a student and click Generate WhatsApp Auto-Reply to draft an accurate response grounded in their batch timings, training focus, and fee voucher data.
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Editable WhatsApp Reply
                  </label>
                  <textarea
                    rows={7}
                    value={replyResult.replyText}
                    onChange={(e) =>
                      setReplyResult({ ...replyResult, replyText: e.target.value })
                    }
                    className="w-full p-3.5 text-sm border border-slate-200 rounded-lg leading-relaxed"
                  />
                </div>

                {replyResult.coachNote && (
                  <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs text-slate-600">
                    <span className="font-semibold text-slate-800">Coach Note: </span>
                    {replyResult.coachNote}
                  </div>
                )}

                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Recipient WhatsApp Number
                  </label>
                  <input
                    value={customSenderPhone || matchedStudent?.parentWhatsapp || ''}
                    onChange={(e) => setCustomSenderPhone(e.target.value)}
                    placeholder="+923001234567"
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      navigator.clipboard.writeText(replyResult.replyText);
                      onToast('Reply copied to clipboard.');
                    }}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                  >
                    <Copy className="w-4 h-4" />
                    Copy Reply
                  </button>

                  <button
                    type="button"
                    disabled={sendingCloud}
                    onClick={handleDispatchReply}
                    className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                  >
                    <Check className="w-4 h-4" />
                    {sendingCloud ? 'Saving...' : 'Log & Dispatch'}
                  </button>

                  {(customSenderPhone || matchedStudent?.parentWhatsapp) && (
                    <a
                      href={buildWhatsappLink(
                        customSenderPhone || matchedStudent?.parentWhatsapp || '',
                        replyResult.replyText
                      )}
                      target="_blank"
                      rel="noopener noreferrer"
                      onClick={() => {
                        void handleDispatchReply();
                      }}
                      className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800"
                    >
                      <ExternalLink className="w-4 h-4" />
                      Open in WhatsApp
                    </a>
                  )}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUB-VIEW 3: WHATSAPP LOGS */}
      {subView === 'logs' && (
        <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          {messageLogs.length === 0 ? (
            <div className="p-12 text-center text-sm text-slate-500">
              No WhatsApp reminders or auto-replies logged yet.
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                    <th className="py-3 px-4">Direction</th>
                    <th className="py-3 px-4">Recipient / Sender</th>
                    <th className="py-3 px-4">Category</th>
                    <th className="py-3 px-4">Message</th>
                    <th className="py-3 px-4">Mode</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 text-sm">
                  {messageLogs.map((log) => (
                    <tr key={log.id} className="hover:bg-slate-50/60">
                      <td className="py-3 px-4 text-xs font-medium capitalize whitespace-nowrap">
                        <span
                          className={
                            log.direction === 'inbound'
                              ? 'text-blue-700'
                              : 'text-emerald-700'
                          }
                        >
                          {log.direction}
                        </span>
                      </td>
                      <td className="py-3 px-4 whitespace-nowrap">
                        <div className="font-medium text-slate-900">{log.recipientName}</div>
                        <div className="text-xs font-mono text-slate-500">
                          {log.recipientPhone}
                        </div>
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-600 capitalize whitespace-nowrap">
                        {log.category.replace('_', ' ')}
                      </td>
                      <td className="py-3 px-4 text-xs text-slate-700 max-w-md">
                        {log.messageText}
                      </td>
                      <td className="py-3 px-4 text-xs font-mono text-slate-500 whitespace-nowrap">
                        {log.deliveryMode}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* Add / Edit Custom Reminder Rule Modal */}
      {ruleModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-2xl w-full max-h-[90vh] overflow-y-auto p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-lg font-semibold text-slate-900">
                {editingRule ? 'Edit Custom Reminder Rule' : 'New Custom WhatsApp Reminder'}
              </h3>
              <button
                type="button"
                onClick={() => setRuleModalOpen(false)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Optional AI Template Drafter */}
            <div className="bg-slate-50 border border-slate-200 rounded-lg p-4 mb-5 space-y-3">
              <div className="text-xs font-semibold text-slate-800">
                Draft Template with Gemini (Optional)
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  value={aiGoal}
                  onChange={(e) => setAiGoal(e.target.value)}
                  placeholder="e.g. Belt grading exam Sunday 9 AM reminder with white dobok & fee clearance"
                  className="flex-1 px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                />
                <select
                  value={aiLanguage}
                  onChange={(e) => setAiLanguage(e.target.value)}
                  className="px-3 py-2 text-xs bg-white border border-slate-200 rounded-lg"
                >
                  <option value="English">English</option>
                  <option value="Roman Urdu">Roman Urdu</option>
                </select>
                <button
                  type="button"
                  onClick={handleDraftWithAi}
                  disabled={draftingAi}
                  className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-60 cursor-pointer whitespace-nowrap"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  {draftingAi ? 'Drafting...' : 'Draft'}
                </button>
              </div>
            </div>

            <form onSubmit={handleSaveRule} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Rule Title *
                </label>
                <input
                  required
                  minLength={2}
                  maxLength={120}
                  value={ruleForm.title}
                  onChange={(e) => setRuleForm({ ...ruleForm, title: e.target.value })}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={ruleForm.category}
                    onChange={(e) =>
                      setRuleForm({
                        ...ruleForm,
                        category: e.target.value as ReminderCategory,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="training_time">Training Time</option>
                    <option value="fee_voucher">Fee Voucher</option>
                    <option value="attendance_alert">Attendance Alert</option>
                    <option value="program_update">Training Program</option>
                    <option value="belt_test">Belt Promotion Test</option>
                    <option value="custom">Custom Notice</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Audience
                  </label>
                  <select
                    value={ruleForm.targetAudience}
                    onChange={(e) =>
                      setRuleForm({
                        ...ruleForm,
                        targetAudience: e.target.value as TargetAudience,
                      })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                  >
                    <option value="both">Parents &amp; Athletes</option>
                    <option value="parents">Parents Only</option>
                    <option value="athletes">Athletes Only</option>
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Trigger Timing *
                  </label>
                  <input
                    required
                    maxLength={120}
                    value={ruleForm.triggerTiming}
                    onChange={(e) =>
                      setRuleForm({ ...ruleForm, triggerTiming: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  WhatsApp Template Message *
                </label>
                <textarea
                  required
                  minLength={5}
                  maxLength={1200}
                  rows={5}
                  value={ruleForm.templateText}
                  onChange={(e) =>
                    setRuleForm({ ...ruleForm, templateText: e.target.value })
                  }
                  className="w-full p-3 text-sm border border-slate-200 rounded-lg"
                />
                <div className="mt-2 flex flex-wrap gap-1.5">
                  {PLACEHOLDER_TOKENS.map((tok) => (
                    <button
                      key={tok}
                      type="button"
                      onClick={() =>
                        setRuleForm((prev) => ({
                          ...prev,
                          templateText: `${prev.templateText} ${tok}`,
                        }))
                      }
                      className="px-2 py-0.5 text-xs font-mono bg-slate-100 hover:bg-slate-200 text-slate-700 rounded cursor-pointer"
                    >
                      {tok}
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-100">
                <button
                  type="button"
                  onClick={() => setRuleModalOpen(false)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingRule}
                  className="px-4 py-2 text-sm font-medium text-white bg-red-600 rounded-lg hover:bg-red-700 disabled:opacity-60 cursor-pointer"
                >
                  {savingRule ? 'Saving...' : 'Save Reminder Rule'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
