import React, { useState, useMemo } from 'react';
import {
  Plus,
  Printer,
  MessageCircle,
  CheckCircle2,
  Clock,
  AlertCircle,
  X,
  Search,
  Download,
} from 'lucide-react';
import {
  doc,
  setDoc,
  updateDoc,
  writeBatch,
  serverTimestamp,
  increment,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import type {
  Student,
  FeeVoucher,
  VoucherStatus,
  ReminderRule,
  TrainingProgram,
} from '../types/academy';
import {
  buildWhatsappLink,
  logWhatsappMessage,
  renderTemplatePlaceholders,
} from '../lib/whatsapp';

interface FeeVouchersTabProps {
  ownerId: string;
  students: Student[];
  programs: TrainingProgram[];
  vouchers: FeeVoucher[];
  reminderRules: ReminderRule[];
  onToast: (msg: string) => void;
}

export const FeeVouchersTab: React.FC<FeeVouchersTabProps> = ({
  ownerId,
  students,
  programs,
  vouchers,
  reminderRules,
  onToast,
}) => {
  const [selectedMonth, setSelectedMonth] = useState(() =>
    new Date().toISOString().slice(0, 7)
  );
  const [statusFilter, setStatusFilter] = useState<'all' | VoucherStatus>('all');
  const [search, setSearch] = useState('');
  const [dueDay, setDueDay] = useState('10');
  const [generating, setGenerating] = useState(false);

  const [payingVoucher, setPayingVoucher] = useState<FeeVoucher | null>(null);
  const [paymentMethod, setPaymentMethod] = useState('JazzCash');
  const [paidDate, setPaidDate] = useState(() => new Date().toISOString().slice(0, 10));

  const [printVoucher, setPrintVoucher] = useState<FeeVoucher | null>(null);
  const [crestError, setCrestError] = useState(false);

  const filteredVouchers = useMemo(() => {
    const q = search.trim().toLowerCase();
    return vouchers.filter((v) => {
      if (selectedMonth && v.billingMonth !== selectedMonth) return false;
      if (statusFilter !== 'all' && v.status !== statusFilter) return false;
      if (!q) return true;
      return (
        v.studentName.toLowerCase().includes(q) ||
        v.voucherNo.toLowerCase().includes(q) ||
        v.parentName.toLowerCase().includes(q)
      );
    });
  }, [vouchers, selectedMonth, statusFilter, search]);

  const monthTotals = useMemo(() => {
    const monthList = vouchers.filter((v) => v.billingMonth === selectedMonth && v.status !== 'voided');
    const total = monthList.reduce((acc, v) => acc + v.amount, 0);
    const collected = monthList
      .filter((v) => v.status === 'paid')
      .reduce((acc, v) => acc + v.amount, 0);
    const pending = monthList
      .filter((v) => v.status === 'pending' || v.status === 'overdue')
      .reduce((acc, v) => acc + v.amount, 0);
    return { total, collected, pending, count: monthList.length };
  }, [vouchers, selectedMonth]);

  const feeRule = useMemo(
    () =>
      reminderRules.find((r) => r.category === 'fee_voucher' && r.isEnabled) || null,
    [reminderRules]
  );

  const handleGenerateMonthVouchers = async () => {
    const activeStudents = students.filter((s) => s.status === 'active');
    if (activeStudents.length === 0) {
      onToast('No active students found to generate vouchers.');
      return;
    }

    const existingForMonth = new Set(
      vouchers
        .filter((v) => v.billingMonth === selectedMonth)
        .map((v) => v.studentId)
    );
    const missingStudents = activeStudents.filter((s) => !existingForMonth.has(s.id));

    if (missingStudents.length === 0) {
      onToast(`All active students already have vouchers for ${selectedMonth}.`);
      return;
    }

    setGenerating(true);
    try {
      const paddedDue = String(Math.min(28, Math.max(1, Number(dueDay) || 10))).padStart(2, '0');
      const dueDate = `${selectedMonth}-${paddedDue}`;
      const batch = writeBatch(db);
      let seq = existingForMonth.size + 1;

      for (const stu of missingStudents) {
        const voucherId = `${selectedMonth}_${stu.id}`;
        const voucherNo = `VCH-${selectedMonth.replace('-', '')}-${String(seq++).padStart(3, '0')}`;
        batch.set(doc(db, 'feeVouchers', voucherId), {
          ownerId,
          voucherNo,
          studentId: stu.id,
          studentName: stu.studentName.slice(0, 120),
          parentName: stu.parentName.slice(0, 120),
          parentWhatsapp: stu.parentWhatsapp.slice(0, 32),
          programName: stu.programName.slice(0, 120),
          billingMonth: selectedMonth,
          amount: stu.monthlyFee,
          dueDate,
          status: 'pending',
          paymentMethod: '',
          paidDate: '',
          reminderSentCount: 0,
          notes: '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      await batch.commit();
      onToast(`Generated ${missingStudents.length} fee vouchers for ${selectedMonth}.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'feeVouchers');
    } finally {
      setGenerating(false);
    }
  };

  const handleConfirmPaid = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!payingVoucher) return;
    try {
      await updateDoc(doc(db, 'feeVouchers', payingVoucher.id), {
        status: 'paid',
        paymentMethod: paymentMethod.slice(0, 40),
        paidDate: paidDate.slice(0, 10),
        notes: `Cleared via ${paymentMethod}`,
        updatedAt: serverTimestamp(),
      });
      onToast(`Voucher ${payingVoucher.voucherNo} marked Paid.`);
      setPayingVoucher(null);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `feeVouchers/${payingVoucher.id}`);
    }
  };

  const handleMarkOverdue = async (v: FeeVoucher) => {
    try {
      await updateDoc(doc(db, 'feeVouchers', v.id), {
        status: 'overdue',
        paymentMethod: v.paymentMethod,
        paidDate: v.paidDate,
        notes: 'Marked overdue for follow-up',
        updatedAt: serverTimestamp(),
      });
      onToast(`Voucher ${v.voucherNo} marked Overdue.`);
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `feeVouchers/${v.id}`);
    }
  };

  const todayDate = new Date().toISOString().slice(0, 10);
  const pastDuePendingVouchers = useMemo(
    () =>
      vouchers.filter(
        (v) =>
          v.billingMonth === selectedMonth &&
          v.status === 'pending' &&
          v.dueDate < todayDate
      ),
    [vouchers, selectedMonth, todayDate]
  );

  const handleAutoFlagOverdue = async () => {
    if (pastDuePendingVouchers.length === 0) {
      onToast('No past-due pending vouchers found for this month.');
      return;
    }
    try {
      const batch = writeBatch(db);
      for (const v of pastDuePendingVouchers) {
        batch.update(doc(db, 'feeVouchers', v.id), {
          status: 'overdue',
          paymentMethod: v.paymentMethod,
          paidDate: v.paidDate,
          notes: 'Auto-flagged overdue past due date',
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      onToast(
        `Flagged ${pastDuePendingVouchers.length} past-due vouchers as Overdue.`
      );
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'feeVouchers');
    }
  };

  const handleExportVouchersCsv = () => {
    if (filteredVouchers.length === 0) {
      onToast(`No fee vouchers found for ${selectedMonth} to export.`);
      return;
    }
    const escapeCell = (value: string) => {
      const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
      return `"${safe.replace(/"/g, '""')}"`;
    };
    const headers = [
      'Voucher No',
      'Billing Month',
      'Athlete Name',
      'Parent Name',
      'Parent WhatsApp',
      'Training Batch',
      'Amount (PKR)',
      'Due Date',
      'Status',
      'Payment Method',
      'Paid Date',
      'WhatsApp Reminders Sent',
    ];
    const rows = filteredVouchers.map((v) => [
      v.voucherNo,
      v.billingMonth,
      v.studentName,
      v.parentName,
      v.parentWhatsapp,
      v.programName,
      String(v.amount),
      v.dueDate,
      v.status,
      v.paymentMethod || '',
      v.paidDate || '',
      String(v.reminderSentCount || 0),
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
    link.setAttribute('download', `fee-vouchers-${selectedMonth}.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onToast(`Exported ${filteredVouchers.length} fee vouchers to CSV.`);
  };

  const buildVoucherMessage = (v: FeeVoucher): string => {
    const student = students.find((s) => s.id === v.studentId) || null;
    const program = student ? programs.find((p) => p.id === student.programId) || null : null;

    if (v.status === 'paid') {
      return `Assalam o Alaikum ${v.parentName}, payment received for Fee Voucher ${v.voucherNo} (${v.billingMonth}) for ${v.studentName}. Amount: PKR ${v.amount.toLocaleString()} via ${v.paymentMethod || 'Academy Desk'} on ${v.paidDate}. Thank you! Pak & World Strikers TKD Academy.`;
    }

    if (feeRule) {
      return renderTemplatePlaceholders(feeRule.templateText, {
        student,
        program,
        voucher: v,
      });
    }

    return `Assalam o Alaikum ${v.parentName}, Fee Voucher ${v.voucherNo} for ${v.studentName} (${v.programName}) for ${v.billingMonth} is PKR ${v.amount.toLocaleString()} (Due: ${v.dueDate}). Status: ${v.status.toUpperCase()}. Kindly clear dues at the dojang or via JazzCash / EasyPaisa / Bank Transfer. Pak & World Strikers TKD Academy.`;
  };

  const handleLogReminderSent = async (v: FeeVoucher) => {
    const msg = buildVoucherMessage(v);
    try {
      await updateDoc(doc(db, 'feeVouchers', v.id), {
        reminderSentCount: increment(1),
        updatedAt: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `feeVouchers/${v.id}`);
    }
    await logWhatsappMessage({
      ownerId,
      studentId: v.studentId,
      recipientName: v.parentName,
      recipientPhone: v.parentWhatsapp,
      direction: 'outbound',
      category: 'fee_voucher',
      messageText: msg,
      deliveryMode: 'whatsapp_link',
      status: 'sent',
    });
    onToast(`Logged WhatsApp voucher dispatch for ${v.studentName}.`);
  };

  return (
    <div className="space-y-6">
      {/* Month Summary Strip */}
      <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Total Billed ({selectedMonth})</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900 mt-2">
            PKR {monthTotals.total.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">{monthTotals.count} vouchers issued</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Collected</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-emerald-700 mt-2">
            PKR {monthTotals.collected.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1">Verified paid vouchers</div>
        </div>
        <div className="bg-white border border-slate-200 rounded-xl p-5">
          <div className="text-xs font-medium text-slate-500">Outstanding Dues</div>
          <div className="text-2xl font-bold font-mono tabular-nums text-red-600 mt-2">
            PKR {monthTotals.pending.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1">Pending &amp; overdue balances</div>
        </div>
      </div>

      {/* Filter & Generator Bar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col xl:flex-row xl:items-center xl:justify-between gap-4">
        <div className="flex flex-wrap items-center gap-3">
          <input
            type="month"
            value={selectedMonth}
            onChange={(e) => setSelectedMonth(e.target.value)}
            aria-label="Billing Month"
            className="px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg bg-white"
          />

          <div className="relative min-w-[200px]">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search voucher or student..."
              className="w-full pl-9 pr-3 py-2 text-sm border border-slate-200 rounded-lg"
            />
          </div>

          <div className="flex items-center gap-1 p-1 bg-slate-100 rounded-lg">
            {(['all', 'pending', 'paid', 'overdue'] as const).map((st) => (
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

        <div className="flex flex-wrap items-center gap-2.5">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span>Due Day:</span>
            <input
              type="number"
              min={1}
              max={28}
              value={dueDay}
              onChange={(e) => setDueDay(e.target.value)}
              className="w-16 px-2 py-1.5 text-sm font-mono tabular-nums border border-slate-200 rounded-lg"
            />
          </div>
          {pastDuePendingVouchers.length > 0 && (
            <button
              type="button"
              onClick={handleAutoFlagOverdue}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-red-200 bg-red-50 text-red-700 text-xs font-medium hover:bg-red-100 transition-colors cursor-pointer whitespace-nowrap"
            >
              <AlertCircle className="w-3.5 h-3.5" />
              Flag Overdue ({pastDuePendingVouchers.length})
            </button>
          )}
          <button
            type="button"
            onClick={handleExportVouchersCsv}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-xs font-medium hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Download className="w-3.5 h-3.5" />
            Export CSV
          </button>
          <button
            type="button"
            onClick={handleGenerateMonthVouchers}
            disabled={generating}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            {generating ? 'Generating...' : `Generate ${selectedMonth} Vouchers`}
          </button>
        </div>
      </div>

      {/* Vouchers Table */}
      <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        {filteredVouchers.length === 0 ? (
          <div className="p-12 text-center">
            <h3 className="text-base font-semibold text-slate-900">
              No fee vouchers for {selectedMonth}
            </h3>
            <p className="text-sm text-slate-500 mt-1 mb-5">
              Click Generate Vouchers above to issue monthly fee vouchers for all active athletes.
            </p>
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50/70 text-xs font-semibold text-slate-500">
                  <th className="py-3 px-4">Voucher No</th>
                  <th className="py-3 px-4">Student &amp; Parent</th>
                  <th className="py-3 px-4">Due Date</th>
                  <th className="py-3 px-4 text-right">Amount</th>
                  <th className="py-3 px-4">Status</th>
                  <th className="py-3 px-4 text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100 text-sm">
                {filteredVouchers.map((v) => {
                  const msg = buildVoucherMessage(v);
                  return (
                    <tr key={v.id} className="hover:bg-slate-50/60">
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        <div>{v.voucherNo}</div>
                        <div className="text-slate-400">
                          {v.reminderSentCount > 0 ? `${v.reminderSentCount} WA sent` : 'Not sent'}
                        </div>
                      </td>
                      <td className="py-3.5 px-4">
                        <div className="font-semibold text-slate-900">{v.studentName}</div>
                        <div className="text-xs text-slate-500">
                          {v.parentName} · <span className="font-mono tabular-nums">{v.parentWhatsapp}</span>
                        </div>
                      </td>
                      <td className="py-3.5 px-4 font-mono text-xs tabular-nums text-slate-700 whitespace-nowrap">
                        {v.dueDate}
                      </td>
                      <td className="py-3.5 px-4 text-right font-mono tabular-nums font-semibold text-slate-900 whitespace-nowrap">
                        PKR {v.amount.toLocaleString()}
                      </td>
                      <td className="py-3.5 px-4 whitespace-nowrap">
                        {v.status === 'paid' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-emerald-700">
                            <CheckCircle2 className="w-3.5 h-3.5" />
                            Paid {v.paymentMethod ? `(${v.paymentMethod})` : ''}
                          </span>
                        )}
                        {v.status === 'pending' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-amber-700">
                            <Clock className="w-3.5 h-3.5" />
                            Pending
                          </span>
                        )}
                        {v.status === 'overdue' && (
                          <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-red-600">
                            <AlertCircle className="w-3.5 h-3.5" />
                            Overdue
                          </span>
                        )}
                        {v.status === 'voided' && (
                          <span className="text-xs font-medium text-slate-400">Voided</span>
                        )}
                      </td>
                      <td className="py-3.5 px-4 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-2">
                          {v.status !== 'paid' && v.status !== 'voided' && (
                            <>
                              <button
                                type="button"
                                onClick={() => setPayingVoucher(v)}
                                className="px-2.5 py-1.5 rounded-md bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 cursor-pointer"
                              >
                                Mark Paid
                              </button>
                              {v.status === 'pending' && (
                                <button
                                  type="button"
                                  onClick={() => handleMarkOverdue(v)}
                                  className="px-2.5 py-1.5 rounded-md border border-slate-300 text-slate-700 text-xs font-medium hover:bg-slate-50 cursor-pointer"
                                >
                                  Overdue
                                </button>
                              )}
                            </>
                          )}

                          <button
                            type="button"
                            onClick={() => setPrintVoucher(v)}
                            title="View / Print Fee Voucher"
                            className="p-2 rounded-md text-slate-600 hover:bg-slate-100 cursor-pointer"
                          >
                            <Printer className="w-4 h-4" />
                          </button>

                          <a
                            href={buildWhatsappLink(v.parentWhatsapp, msg)}
                            target="_blank"
                            rel="noopener noreferrer"
                            onClick={() => {
                              void handleLogReminderSent(v);
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800"
                          >
                            <MessageCircle className="w-3.5 h-3.5" />
                            {v.status === 'paid' ? 'Send Receipt' : 'WhatsApp'}
                          </a>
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

      {/* Mark Paid Modal */}
      {payingVoucher && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-md w-full p-6">
            <div className="flex items-center justify-between mb-4">
              <h3 className="text-base font-semibold text-slate-900">
                Record Fee Payment
              </h3>
              <button
                type="button"
                onClick={() => setPayingVoucher(null)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 mb-4 font-mono">
              {payingVoucher.voucherNo} · {payingVoucher.studentName} · PKR {payingVoucher.amount.toLocaleString()}
            </p>
            <form onSubmit={handleConfirmPaid} className="space-y-4">
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-200 rounded-lg bg-white"
                >
                  <option value="JazzCash">JazzCash</option>
                  <option value="EasyPaisa">EasyPaisa</option>
                  <option value="Bank Transfer">Bank Transfer</option>
                  <option value="Cash">Cash at Dojang Desk</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Payment Date
                </label>
                <input
                  type="date"
                  required
                  value={paidDate}
                  onChange={(e) => setPaidDate(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-200 rounded-lg"
                />
              </div>
              <div className="flex items-center justify-end gap-3 pt-2">
                <button
                  type="button"
                  onClick={() => setPayingVoucher(null)}
                  className="px-4 py-2 text-sm font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 text-sm font-medium text-white bg-emerald-700 rounded-lg hover:bg-emerald-800 cursor-pointer"
                >
                  Confirm Payment
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Printable Official Fee Voucher Modal */}
      {printVoucher && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-xl max-w-lg w-full p-8 print-only-voucher">
            <div className="flex items-start justify-between border-b border-slate-200 pb-5 mb-5">
              <div className="flex items-center gap-3">
                {!crestError && (
                  <img
                    src="/assets/aistudio/channels4_profile_6__df081c3c.jpg"
                    alt="Pak & World Strikers TKD Academy Logo"
                    referrerPolicy="no-referrer"
                    onError={() => setCrestError(true)}
                    className="w-12 h-12 rounded-full object-cover border border-slate-200"
                  />
                )}
                <div>
                  <h3 className="text-lg font-bold text-slate-900">
                    Pak &amp; World Strikers TKD Academy
                  </h3>
                  <p className="text-xs text-slate-500">Official Monthly Fee Voucher</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPrintVoucher(null)}
                className="p-1.5 rounded-md text-slate-500 hover:bg-slate-100 no-print cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-2 gap-y-3 gap-x-4 text-sm mb-6">
              <div>
                <div className="text-xs text-slate-500">Voucher Number</div>
                <div className="font-mono font-semibold text-slate-900">{printVoucher.voucherNo}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Billing Month</div>
                <div className="font-mono font-semibold text-slate-900">{printVoucher.billingMonth}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Athlete Name</div>
                <div className="font-semibold text-slate-900">{printVoucher.studentName}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Parent / Guardian</div>
                <div className="text-slate-800">{printVoucher.parentName}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Training Batch</div>
                <div className="text-slate-800">{printVoucher.programName}</div>
              </div>
              <div>
                <div className="text-xs text-slate-500">Due Date</div>
                <div className="font-mono text-slate-800">{printVoucher.dueDate}</div>
              </div>
            </div>

            <div className="border-y border-slate-200 py-4 flex items-center justify-between mb-6">
              <div>
                <div className="text-xs text-slate-500">Monthly Tuition Fee</div>
                <div className="text-xs font-medium capitalize text-slate-700 mt-0.5">
                  Status: {printVoucher.status}
                  {printVoucher.paymentMethod ? ` (${printVoucher.paymentMethod})` : ''}
                </div>
              </div>
              <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
                PKR {printVoucher.amount.toLocaleString()}
              </div>
            </div>

            <div className="flex items-center justify-end gap-3 no-print">
              <button
                type="button"
                onClick={() => window.print()}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-sm font-medium hover:bg-slate-800 cursor-pointer"
              >
                <Printer className="w-4 h-4" />
                Print Voucher
              </button>
              <a
                href={buildWhatsappLink(printVoucher.parentWhatsapp, buildVoucherMessage(printVoucher))}
                target="_blank"
                rel="noopener noreferrer"
                onClick={() => {
                  void handleLogReminderSent(printVoucher);
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 text-white text-sm font-medium hover:bg-emerald-800"
              >
                <MessageCircle className="w-4 h-4" />
                Send via WhatsApp
              </a>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
