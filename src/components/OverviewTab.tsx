import React, { useState, useMemo } from 'react';
import {
  Users,
  CalendarCheck,
  Receipt,
  MessageSquare,
  ArrowUpRight,
  Database,
  Clock,
  Sparkles,
  Award,
  RefreshCw,
} from 'lucide-react';
import {
  BELT_RANKS,
  type ActiveTab,
  type Student,
  type TrainingProgram,
  type AttendanceRecord,
  type FeeVoucher,
  type BeltPromotionTest,
  type MessageLog,
} from '../types/academy';
import { buildWhatsappLink } from '../lib/whatsapp';

interface OverviewTabProps {
  students: Student[];
  programs: TrainingProgram[];
  attendance: AttendanceRecord[];
  vouchers: FeeVoucher[];
  beltTests: BeltPromotionTest[];
  messageLogs: MessageLog[];
  onNavigate: (tab: ActiveTab) => void;
  onSeedSampleData: () => Promise<void>;
  seeding: boolean;
}

interface AcademyInsightBrief {
  headline: string;
  healthSummary: string;
  priorities: Array<{
    title: string;
    detail: string;
    area: 'attendance' | 'vouchers' | 'beltTests' | 'programs' | 'whatsapp';
    urgency: 'high' | 'medium' | 'normal';
  }>;
}

export const OverviewTab: React.FC<OverviewTabProps> = ({
  students,
  programs,
  attendance,
  vouchers,
  beltTests,
  messageLogs,
  onNavigate,
  onSeedSampleData,
  seeding,
}) => {
  const today = new Date().toISOString().slice(0, 10);
  const activeStudents = students.filter((s) => s.status === 'active');
  const todayAttendance = attendance.filter((a) => a.date === today);
  const presentToday = todayAttendance.filter((a) => a.status === 'present' || a.status === 'late').length;
  const absentToday = todayAttendance.filter((a) => a.status === 'absent');

  const unpaidVouchers = vouchers.filter(
    (v) => v.status === 'pending' || v.status === 'overdue'
  );
  const unpaidTotalPkr = unpaidVouchers.reduce((sum, v) => sum + v.amount, 0);
  const overdueCount = vouchers.filter((v) => v.status === 'overdue').length;

  const isEmptyAcademy = students.length === 0 && programs.length === 0;

  const [insightsLoading, setInsightsLoading] = useState(false);
  const [insightsError, setInsightsError] = useState<string | null>(null);
  const [insights, setInsights] = useState<AcademyInsightBrief | null>(null);

  const beltDistribution = useMemo(() => {
    const counts = new Map<string, number>();
    activeStudents.forEach((s) => {
      counts.set(s.beltRank, (counts.get(s.beltRank) || 0) + 1);
    });
    const ordered = BELT_RANKS.map((belt) => ({
      belt,
      count: counts.get(belt) || 0,
    })).filter((row) => row.count > 0);
    return ordered;
  }, [activeStudents]);

  const chronicAbsentStudents = useMemo(() => {
    const absMap = new Map<string, { studentName: string; count: number }>();
    attendance.forEach((rec) => {
      if (rec.status === 'absent') {
        const cur = absMap.get(rec.studentId) || {
          studentName: rec.studentName,
          count: 0,
        };
        cur.count += 1;
        absMap.set(rec.studentId, cur);
      }
    });
    return Array.from(absMap.values())
      .filter((x) => x.count >= 2)
      .sort((a, b) => b.count - a.count)
      .slice(0, 5);
  }, [attendance]);

  const nextBeltTest = useMemo(
    () =>
      beltTests
        .filter((t) => t.status === 'scheduled')
        .sort((a, b) => a.testDate.localeCompare(b.testDate))[0] || null,
    [beltTests]
  );

  const handleGenerateInsights = async () => {
    setInsightsLoading(true);
    setInsightsError(null);
    try {
      const totalLogged = attendance.length;
      const presentTotal = attendance.filter(
        (a) => a.status === 'present' || a.status === 'late'
      ).length;
      const overallRate =
        totalLogged > 0 ? Math.round((presentTotal / totalLogged) * 100) : 0;

      const snapshot = {
        date: today,
        activeStudentsCount: activeStudents.length,
        totalStudentsCount: students.length,
        activeProgramsCount: programs.filter((p) => p.status === 'active').length,
        overallAttendanceRatePct: overallRate,
        absentTodayCount: absentToday.length,
        frequentAbsentees: chronicAbsentStudents,
        unpaidVouchersCount: unpaidVouchers.length,
        overdueVouchersCount: overdueCount,
        unpaidTotalPkr,
        nextBeltTest: nextBeltTest
          ? {
              title: nextBeltTest.title,
              testDate: nextBeltTest.testDate,
              eligibleBelts: nextBeltTest.eligibleBelts,
            }
          : null,
        totalMessagesLogged: messageLogs.length,
      };

      const res = await fetch('/api/academy/insights', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ snapshot }),
      });
      const data = await res.json();
      if (!res.ok) {
        setInsightsError(data.error || 'Could not generate academy insights.');
        return;
      }
      setInsights(data);
    } catch {
      setInsightsError('Network error generating academy insights.');
    } finally {
      setInsightsLoading(false);
    }
  };

  return (
    <div className="space-y-8">
      {isEmptyAcademy && (
        <div className="bg-white border border-slate-200 rounded-xl p-6 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
          <div>
            <h2 className="text-lg font-semibold text-slate-900">
              Welcome to Pak &amp; World Strikers TKD Academy
            </h2>
            <p className="text-sm text-slate-600 mt-1 max-w-2xl">
              Your database is ready. Load a starter set of training batches, sample athletes, monthly fee vouchers, and WhatsApp reminder templates to test everything immediately, or create your first training program manually.
            </p>
          </div>
          <div className="flex items-center gap-3 shrink-0">
            <button
              type="button"
              onClick={onSeedSampleData}
              disabled={seeding}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <Database className="w-4 h-4" />
              {seeding ? 'Loading Academy Data...' : 'Load Sample Academy Data'}
            </button>
            <button
              type="button"
              onClick={() => onNavigate('programs')}
              className="px-4 py-2 rounded-lg border border-slate-300 text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
            >
              Add Program Manually
            </button>
          </div>
        </div>
      )}

      {/* 4-column KPI strip */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('students')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 mb-3">
            <span className="text-xs font-medium">Active Athletes</span>
            <Users className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {activeStudents.length}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {students.length} total enrolled · {programs.filter((p) => p.status === 'active').length} active batches
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('attendance')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 mb-3">
            <span className="text-xs font-medium">Today&apos;s Roll Call</span>
            <CalendarCheck className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {presentToday}
            <span className="text-base font-normal text-slate-400"> / {todayAttendance.length || activeStudents.length}</span>
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {absentToday.length} absent today · {today}
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('vouchers')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 mb-3">
            <span className="text-xs font-medium">Unpaid Fee Vouchers</span>
            <Receipt className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            PKR {unpaidTotalPkr.toLocaleString()}
          </div>
          <div className="text-xs text-slate-500 mt-1 tabular-nums">
            {unpaidVouchers.length} open vouchers · {overdueCount} overdue
          </div>
        </button>

        <button
          type="button"
          onClick={() => onNavigate('whatsapp')}
          className="text-left bg-white border border-slate-200 rounded-xl p-5 hover:border-slate-300 transition-colors cursor-pointer"
        >
          <div className="flex items-center justify-between text-slate-500 mb-3">
            <span className="text-xs font-medium">WhatsApp Dispatches</span>
            <MessageSquare className="w-4 h-4 text-slate-400" />
          </div>
          <div className="text-2xl font-bold font-mono tabular-nums text-slate-900">
            {messageLogs.length}
          </div>
          <div className="text-xs text-slate-500 mt-1">
            Reminders &amp; parent auto-replies logged
          </div>
        </button>
      </div>

      {/* Main 2-column summary */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Training Programs &amp; Batch Schedule
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Live timings referenced in WhatsApp reminders and parent replies
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('programs')}
              className="text-xs font-medium text-red-600 hover:text-red-700 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              Manage Programs
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          {programs.length === 0 ? (
            <div className="p-8 text-center text-sm text-slate-500">
              No training programs added yet.
            </div>
          ) : (
            <div className="divide-y divide-slate-100">
              {programs.map((prog) => {
                const count = students.filter((s) => s.programId === prog.id && s.status === 'active').length;
                return (
                  <div key={prog.id} className="px-6 py-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-slate-900">
                        {prog.name}
                      </div>
                      <div className="text-xs text-slate-500 mt-1 flex flex-wrap items-center gap-x-2 gap-y-1">
                        <span>{prog.days}</span>
                        <span aria-hidden="true">·</span>
                        <span className="font-mono tabular-nums text-slate-700">{prog.timeSlot}</span>
                        <span aria-hidden="true">·</span>
                        <span>{prog.coachName}</span>
                        <span aria-hidden="true">·</span>
                        <span>{prog.matArea}</span>
                      </div>
                    </div>
                    <div className="text-xs font-mono tabular-nums text-slate-600 shrink-0">
                      {count} athletes
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl">
          <div className="px-6 py-4 border-b border-slate-100 flex items-center justify-between">
            <div>
              <h3 className="text-base font-semibold text-slate-900">
                Action Queue &amp; WhatsApp Log
              </h3>
              <p className="text-xs text-slate-500 mt-0.5">
                Priority parent notifications and recent replies
              </p>
            </div>
            <button
              type="button"
              onClick={() => onNavigate('whatsapp')}
              className="text-xs font-medium text-red-600 hover:text-red-700 inline-flex items-center gap-1 cursor-pointer whitespace-nowrap"
            >
              Open Reply Desk
              <ArrowUpRight className="w-3.5 h-3.5" />
            </button>
          </div>

          <div className="divide-y divide-slate-100">
            {absentToday.slice(0, 3).map((rec) => {
              const msg = `Assalam o Alaikum ${rec.parentName}, ${rec.studentName} was marked absent today (${rec.date}) in ${rec.programName} at Pak & World Strikers TKD Academy. Kindly let us know if everything is alright.`;
              return (
                <div key={rec.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-sm font-medium text-slate-900 truncate">
                      Absent Alert: {rec.studentName}
                    </div>
                    <div className="text-xs text-slate-500 truncate">
                      Parent: {rec.parentName} · {rec.programName}
                    </div>
                  </div>
                  <a
                    href={buildWhatsappLink(rec.parentWhatsapp, msg)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="px-3 py-1.5 rounded-md bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    WhatsApp Parent
                  </a>
                </div>
              );
            })}

            {unpaidVouchers
              .filter((v) => v.status === 'overdue')
              .slice(0, 3)
              .map((v) => {
                const msg = `Assalam o Alaikum ${v.parentName}, gentle reminder for Fee Voucher ${v.voucherNo} (${v.billingMonth}) of PKR ${v.amount.toLocaleString()} for ${v.studentName} (Due: ${v.dueDate}). Pak & World Strikers TKD Academy.`;
                return (
                  <div key={v.id} className="px-6 py-3.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <div className="text-sm font-medium text-slate-900 truncate">
                        Overdue Voucher: {v.studentName}
                      </div>
                      <div className="text-xs text-slate-500 font-mono tabular-nums truncate">
                        {v.voucherNo} · PKR {v.amount.toLocaleString()} · Due {v.dueDate}
                      </div>
                    </div>
                    <a
                      href={buildWhatsappLink(v.parentWhatsapp, msg)}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="px-3 py-1.5 rounded-md border border-slate-300 text-slate-700 text-xs font-medium hover:bg-slate-50 transition-colors whitespace-nowrap shrink-0"
                    >
                      Send Reminder
                    </a>
                  </div>
                );
              })}

            {messageLogs.slice(0, 4).map((log) => (
              <div key={log.id} className="px-6 py-3.5">
                <div className="flex items-center justify-between text-xs text-slate-500 mb-1">
                  <span className="font-medium text-slate-800">
                    {log.direction === 'inbound' ? 'From' : 'To'} {log.recipientName}
                  </span>
                  <span className="font-mono tabular-nums inline-flex items-center gap-1">
                    <Clock className="w-3 h-3" />
                    {log.category.replace('_', ' ')}
                  </span>
                </div>
                <p className="text-xs text-slate-600 line-clamp-2">{log.messageText}</p>
              </div>
            ))}

            {absentToday.length === 0 &&
              overdueCount === 0 &&
              messageLogs.length === 0 && (
                <div className="p-8 text-center text-sm text-slate-500">
                  No pending absentee alerts or WhatsApp logs yet.
                </div>
              )}
          </div>
        </div>
      </div>

      {/* Advanced Analytics: Belt Distribution & AI Academy Advisor */}
      {!isEmptyAcademy && (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Belt Rank Distribution */}
          <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex items-center justify-between">
              <div>
                <h3 className="text-base font-semibold text-slate-900">
                  Belt Rank Cohort Distribution
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Active athletes across Taekwondo belt levels
                </p>
              </div>
              <button
                type="button"
                onClick={() => onNavigate('beltTests')}
                className="text-xs font-medium text-red-600 hover:text-red-700 inline-flex items-center gap-1 cursor-pointer"
              >
                Belt Tests
                <ArrowUpRight className="w-3.5 h-3.5" />
              </button>
            </div>

            {beltDistribution.length === 0 ? (
              <p className="text-xs text-slate-500 py-4">No active athletes enrolled yet.</p>
            ) : (
              <div className="space-y-2.5">
                {beltDistribution.map((row) => {
                  const pct =
                    activeStudents.length > 0
                      ? Math.round((row.count / activeStudents.length) * 100)
                      : 0;
                  return (
                    <div key={row.belt} className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-slate-800">{row.belt}</span>
                        <span className="font-mono tabular-nums text-slate-500">
                          {row.count} ({pct}%)
                        </span>
                      </div>
                      <div className="h-2 w-full bg-slate-100 rounded overflow-hidden">
                        <div
                          className="h-full bg-slate-900 rounded"
                          style={{ width: `${Math.max(4, pct)}%` }}
                        />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {nextBeltTest && (
              <div className="pt-3 border-t border-slate-100 flex items-center justify-between gap-3 text-xs">
                <div className="min-w-0">
                  <div className="font-semibold text-slate-900 inline-flex items-center gap-1.5">
                    <Award className="w-3.5 h-3.5 text-red-600" />
                    Next Grading: {nextBeltTest.title}
                  </div>
                  <div className="font-mono text-slate-500 mt-0.5">
                    {nextBeltTest.testDate} · {nextBeltTest.testTime}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => onNavigate('beltTests')}
                  className="px-2.5 py-1 rounded border border-slate-300 text-slate-700 font-medium hover:bg-slate-50 cursor-pointer shrink-0"
                >
                  Manage
                </button>
              </div>
            )}
          </div>

          {/* Gemini Academy Director Brief */}
          <div className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
              <div>
                <h3 className="text-base font-semibold text-slate-900 flex items-center gap-2">
                  <Sparkles className="w-4 h-4 text-red-600" />
                  Smart Academy Coach Brief
                </h3>
                <p className="text-xs text-slate-500 mt-0.5">
                  Analyzes live attendance, overdue fees, and grading readiness for prioritized follow-up.
                </p>
              </div>
              <button
                type="button"
                onClick={handleGenerateInsights}
                disabled={insightsLoading}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800 disabled:opacity-60 cursor-pointer shrink-0 whitespace-nowrap"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${insightsLoading ? 'animate-spin' : ''}`}
                />
                {insightsLoading
                  ? 'Analyzing Academy...'
                  : insights
                  ? 'Refresh Brief'
                  : 'Generate Coach Brief'}
              </button>
            </div>

            {insightsError && (
              <div className="p-3 rounded-lg bg-red-50 border border-red-200 text-xs text-red-700">
                {insightsError}
              </div>
            )}

            {!insights && !insightsLoading && (
              <div className="p-6 rounded-lg border border-dashed border-slate-200 bg-slate-50/70 text-xs text-slate-600 leading-relaxed">
                Click <span className="font-semibold text-slate-900">Generate Coach Brief</span> to review attendance drop-offs, unpaid voucher priorities, and belt promotion readiness grounded in your live academy records.
              </div>
            )}

            {insights && (
              <div className="space-y-4">
                <div className="p-4 rounded-lg bg-slate-50 border border-slate-200">
                  <div className="text-sm font-bold text-slate-900">
                    {insights.headline}
                  </div>
                  <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                    {insights.healthSummary}
                  </p>
                </div>

                <div className="divide-y divide-slate-100 border border-slate-200 rounded-lg">
                  {insights.priorities.map((item, idx) => (
                    <div
                      key={idx}
                      className="p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="flex items-center gap-2">
                          <span
                            className={`text-[10px] font-mono uppercase font-semibold ${
                              item.urgency === 'high'
                                ? 'text-red-600'
                                : item.urgency === 'medium'
                                ? 'text-amber-700'
                                : 'text-slate-500'
                            }`}
                          >
                            [{item.urgency}]
                          </span>
                          <span className="text-xs font-semibold text-slate-900">
                            {item.title}
                          </span>
                        </div>
                        <p className="text-xs text-slate-600 mt-1">{item.detail}</p>
                      </div>
                      <button
                        type="button"
                        onClick={() => onNavigate(item.area)}
                        className="px-3 py-1.5 rounded border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer shrink-0 self-start sm:self-center"
                      >
                        Open
                      </button>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
