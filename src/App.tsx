import React, { useState, useEffect } from 'react';
import {
  LayoutDashboard,
  Users,
  CalendarCheck,
  Receipt,
  Clock,
  Award,
  FileSpreadsheet,
  MessageSquare,
  LogOut,
  Menu,
  X,
  ShieldCheck,
} from 'lucide-react';
import {
  onAuthStateChanged,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  query,
  where,
  limit,
  onSnapshot,
  doc,
  getDoc,
  setDoc,
  serverTimestamp,
} from 'firebase/firestore';
import {
  auth,
  db,
  signInWithGoogleWorkspace,
  getWorkspaceAccessToken,
  setWorkspaceAccessToken,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import { seedAcademySampleData } from './lib/seedData';
import type {
  ActiveTab,
  Student,
  TrainingProgram,
  AttendanceRecord,
  FeeVoucher,
  BeltPromotionTest,
  AcademyForm,
  ReminderRule,
  MessageLog,
} from './types/academy';
import { ErrorBoundary } from './components/ErrorBoundary';
import { LoginScreen } from './components/LoginScreen';
import { OverviewTab } from './components/OverviewTab';
import { StudentsTab } from './components/StudentsTab';
import { AttendanceTab } from './components/AttendanceTab';
import { FeeVouchersTab } from './components/FeeVouchersTab';
import { ProgramsTab } from './components/ProgramsTab';
import { BeltTestsTab } from './components/BeltTestsTab';
import { GoogleFormsTab } from './components/GoogleFormsTab';
import { WhatsAppAutomationTab } from './components/WhatsAppAutomationTab';

const NAV_ITEMS: Array<{
  id: ActiveTab;
  label: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'overview', label: 'Academy Overview', icon: LayoutDashboard },
  { id: 'students', label: 'Students & Athletes', icon: Users },
  { id: 'attendance', label: 'Attendance & Alerts', icon: CalendarCheck },
  { id: 'vouchers', label: 'Fee Vouchers', icon: Receipt },
  { id: 'programs', label: 'Training Schedule', icon: Clock },
  { id: 'beltTests', label: 'Belt Promotion Tests', icon: Award },
  { id: 'forms', label: 'Google Forms', icon: FileSpreadsheet },
  { id: 'whatsapp', label: 'WhatsApp Automation', icon: MessageSquare },
];

function AcademyWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [signingIn, setSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [activeTab, setActiveTab] = useState<ActiveTab>('overview');
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [crestError, setCrestError] = useState(false);
  const [whatsappCloudConfigured, setWhatsappCloudConfigured] = useState(false);

  const [students, setStudents] = useState<Student[]>([]);
  const [programs, setPrograms] = useState<TrainingProgram[]>([]);
  const [attendance, setAttendance] = useState<AttendanceRecord[]>([]);
  const [vouchers, setVouchers] = useState<FeeVoucher[]>([]);
  const [beltTests, setBeltTests] = useState<BeltPromotionTest[]>([]);
  const [academyForms, setAcademyForms] = useState<AcademyForm[]>([]);
  const [reminderRules, setReminderRules] = useState<ReminderRule[]>([]);
  const [messageLogs, setMessageLogs] = useState<MessageLog[]>([]);
  const [workspaceToken, setWorkspaceToken] = useState<string | null>(() =>
    getWorkspaceAccessToken()
  );
  const [dataLoading, setDataLoading] = useState(true);

  const showToast = (message: string) => {
    setToast(message);
  };

  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 3500);
    return () => clearTimeout(timer);
  }, [toast]);

  // Check server WhatsApp Cloud API availability
  useEffect(() => {
    fetch('/api/health')
      .then((res) => res.json())
      .then((data) => {
        if (typeof data?.whatsappCloudConfigured === 'boolean') {
          setWhatsappCloudConfigured(data.whatsappCloudConfigured);
        }
      })
      .catch(() => {
        // Keep false
      });
  }, []);

  // Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, async (currentUser) => {
      setUser(currentUser);
      setAuthReady(true);
      if (!currentUser) {
        setWorkspaceAccessToken(null);
        setWorkspaceToken(null);
      }

      if (currentUser) {
        // Ensure split profile + private contact documents exist
        try {
          const userRef = doc(db, 'users', currentUser.uid);
          const snap = await getDoc(userRef);
          if (!snap.exists()) {
            await setDoc(userRef, {
              uid: currentUser.uid,
              displayName: (currentUser.displayName || 'Academy Coach').slice(0, 120),
              academyName: 'Pak & World Strikers TKD Academy',
              role: 'coach',
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
            await setDoc(doc(db, 'users', currentUser.uid, 'private', 'contact'), {
              uid: currentUser.uid,
              email: (currentUser.email || '').slice(0, 200),
              whatsappBusinessPhone: '',
              updatedAt: serverTimestamp(),
            });
          }
        } catch (err) {
          handleFirestoreError(err, OperationType.WRITE, `users/${currentUser.uid}`);
        }
      }
    });
    return unsubscribe;
  }, []);

  // Live Firestore subscriptions gated strictly on authReady + uid
  const uid = user?.uid;
  useEffect(() => {
    if (!authReady || !uid) {
      setDataLoading(false);
      return;
    }

    setDataLoading(true);
    let loadedCount = 0;
    const markLoaded = () => {
      loadedCount += 1;
      if (loadedCount >= 8) {
        setDataLoading(false);
      }
    };

    const unsubPrograms = onSnapshot(
      query(collection(db, 'trainingPrograms'), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as TrainingProgram));
        list.sort((a, b) => a.name.localeCompare(b.name));
        setPrograms(list);
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'trainingPrograms')
    );

    const unsubStudents = onSnapshot(
      query(collection(db, 'students'), where('ownerId', '==', uid), limit(250)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as Student));
        list.sort((a, b) => a.rollNo.localeCompare(b.rollNo));
        setStudents(list);
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'students')
    );

    const unsubAttendance = onSnapshot(
      query(collection(db, 'attendance'), where('ownerId', '==', uid), limit(300)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AttendanceRecord));
        list.sort((a, b) => b.date.localeCompare(a.date));
        setAttendance(list);
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'attendance')
    );

    const unsubVouchers = onSnapshot(
      query(collection(db, 'feeVouchers'), where('ownerId', '==', uid), limit(300)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as FeeVoucher));
        list.sort((a, b) => b.voucherNo.localeCompare(a.voucherNo));
        setVouchers(list);
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'feeVouchers')
    );

    const unsubRules = onSnapshot(
      query(collection(db, 'reminderRules'), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as ReminderRule));
        setReminderRules(list);
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'reminderRules')
    );

    const unsubLogs = onSnapshot(
      query(collection(db, 'messageLogs'), where('ownerId', '==', uid), limit(100)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as MessageLog));
        list.sort((a, b) => {
          const tA = a.createdAt?.toMillis?.() || 0;
          const tB = b.createdAt?.toMillis?.() || 0;
          return tB - tA;
        });
        setMessageLogs(list);
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'messageLogs')
    );

    const unsubBeltTests = onSnapshot(
      query(collection(db, 'beltTests'), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs.map(
          (d) => ({ id: d.id, ...d.data() } as BeltPromotionTest)
        );
        list.sort((a, b) => b.testDate.localeCompare(a.testDate));
        setBeltTests(list);
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'beltTests')
    );

    const unsubAcademyForms = onSnapshot(
      query(collection(db, 'academyForms'), where('ownerId', '==', uid), limit(50)),
      (snap) => {
        const list = snap.docs.map((d) => ({ id: d.id, ...d.data() } as AcademyForm));
        list.sort((a, b) => a.title.localeCompare(b.title));
        setAcademyForms(list);
        markLoaded();
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'academyForms')
    );

    return () => {
      unsubPrograms();
      unsubStudents();
      unsubAttendance();
      unsubVouchers();
      unsubRules();
      unsubLogs();
      unsubBeltTests();
      unsubAcademyForms();
    };
  }, [authReady, uid]);

  const handleSignIn = async () => {
    setSigningIn(true);
    setAuthError(null);
    try {
      const res = await signInWithGoogleWorkspace();
      if (res.accessToken) {
        setWorkspaceToken(res.accessToken);
      }
    } catch (err) {
      setAuthError(
        err instanceof Error ? err.message : 'Unable to complete Google Sign-In.'
      );
    } finally {
      setSigningIn(false);
    }
  };

  const handleConnectGoogleForms = async (): Promise<string | null> => {
    const res = await signInWithGoogleWorkspace();
    if (res.accessToken) {
      setWorkspaceToken(res.accessToken);
    }
    return res.accessToken;
  };

  const handleInvalidateWorkspaceToken = () => {
    setWorkspaceAccessToken(null);
    setWorkspaceToken(null);
  };

  const handleSignOut = async () => {
    setWorkspaceAccessToken(null);
    setWorkspaceToken(null);
    await signOut(auth);
  };

  const handleSeedSampleData = async () => {
    if (!uid) return;
    setSeeding(true);
    try {
      await seedAcademySampleData(uid);
      showToast('Loaded sample Pak & World Strikers athletes, schedules, and vouchers.');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center p-6">
        <div className="text-sm text-slate-500">Connecting to Academy Portal...</div>
      </div>
    );
  }

  if (!user) {
    return (
      <LoginScreen
        onSignIn={handleSignIn}
        signingIn={signingIn}
        authError={authError}
      />
    );
  }

  const currentNav = NAV_ITEMS.find((item) => item.id === activeTab) || NAV_ITEMS[0];

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col lg:flex-row">
      {/* Desktop Sidebar */}
      <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-slate-900 text-slate-200 border-r border-slate-800 no-print">
        <div className="px-5 py-5 border-b border-slate-800 flex items-center gap-3">
          {!crestError ? (
            <img
              src="/assets/aistudio/channels4_profile_6__df081c3c.jpg"
              alt="Pak & World Strikers TKD Academy Logo"
              referrerPolicy="no-referrer"
              onError={() => setCrestError(true)}
              className="w-9 h-9 rounded-full object-cover shrink-0"
            />
          ) : (
            <div className="w-9 h-9 rounded-lg bg-slate-800 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5 text-red-500" />
            </div>
          )}
          <div className="min-w-0">
            <div className="text-sm font-bold text-white leading-tight truncate">
              Pak &amp; World Strikers
            </div>
            <div className="text-xs text-slate-400 truncate">TKD Academy</div>
          </div>
        </div>

        <nav className="flex-1 px-3 py-5 space-y-1">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const isActive = activeTab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setActiveTab(item.id)}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-colors cursor-pointer ${
                  isActive
                    ? 'bg-red-600 text-white'
                    : 'text-slate-300 hover:bg-slate-800 hover:text-white'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0" />
                <span className="truncate">{item.label}</span>
              </button>
            );
          })}
        </nav>

        <div className="px-4 py-4 border-t border-slate-800 space-y-3">
          <div className="min-w-0">
            <div className="text-xs font-semibold text-white truncate">
              {user.displayName || 'Academy Coach'}
            </div>
            <div className="text-xs text-slate-400 truncate">{user.email}</div>
          </div>
          <button
            type="button"
            onClick={handleSignOut}
            className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-700 text-xs font-medium text-slate-300 hover:bg-slate-800 hover:text-white transition-colors cursor-pointer"
          >
            <LogOut className="w-3.5 h-3.5" />
            Sign Out
          </button>
        </div>
      </aside>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="fixed inset-0 z-50 lg:hidden bg-slate-950/60 flex">
          <div className="w-72 bg-slate-900 text-slate-200 flex flex-col h-full">
            <div className="px-5 py-4 border-b border-slate-800 flex items-center justify-between">
              <span className="text-sm font-bold text-white">
                Pak &amp; World Strikers TKD
              </span>
              <button
                type="button"
                onClick={() => setMobileMenuOpen(false)}
                className="p-1.5 rounded text-slate-400 hover:text-white"
              >
                <X className="w-5 h-5" />
              </button>
            </div>
            <nav className="flex-1 px-3 py-4 space-y-1">
              {NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const isActive = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium ${
                      isActive
                        ? 'bg-red-600 text-white'
                        : 'text-slate-300 hover:bg-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-800">
              <button
                type="button"
                onClick={handleSignOut}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 rounded-lg border border-slate-700 text-xs font-medium text-slate-300"
              >
                <LogOut className="w-3.5 h-3.5" />
                Sign Out
              </button>
            </div>
          </div>
          <div className="flex-1" onClick={() => setMobileMenuOpen(false)} />
        </div>
      )}

      {/* Main Content Area */}
      <div className="flex-1 lg:pl-64 flex flex-col min-h-screen">
        {/* Top Header */}
        <header className="bg-white border-b border-slate-200 px-4 sm:px-8 py-4 flex items-center justify-between gap-4 no-print">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setMobileMenuOpen(true)}
              aria-label="Open navigation menu"
              className="lg:hidden p-2 rounded-lg border border-slate-200 text-slate-700 hover:bg-slate-50"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="text-xs text-slate-500 truncate">
                Pak &amp; World Strikers TKD Academy
              </div>
              <h1 className="text-lg font-bold text-slate-900 truncate">
                {currentNav.label}
              </h1>
            </div>
          </div>

          <div className="shrink-0">
            <button
              type="button"
              onClick={() => setActiveTab('whatsapp')}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-emerald-700 text-white text-xs sm:text-sm font-medium hover:bg-emerald-800 transition-colors cursor-pointer whitespace-nowrap"
            >
              <MessageSquare className="w-4 h-4" />
              WhatsApp Desk
            </button>
          </div>
        </header>

        {/* Main Viewport */}
        <main className="flex-1 p-4 sm:p-8 max-w-7xl w-full mx-auto">
          {dataLoading ? (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                {[1, 2, 3, 4].map((i) => (
                  <div
                    key={i}
                    className="h-28 bg-white border border-slate-200 rounded-xl animate-pulse"
                  />
                ))}
              </div>
              <div className="h-72 bg-white border border-slate-200 rounded-xl animate-pulse" />
            </div>
          ) : (
            <>
              {activeTab === 'overview' && (
                <OverviewTab
                  students={students}
                  programs={programs}
                  attendance={attendance}
                  vouchers={vouchers}
                  beltTests={beltTests}
                  messageLogs={messageLogs}
                  onNavigate={setActiveTab}
                  onSeedSampleData={handleSeedSampleData}
                  seeding={seeding}
                />
              )}

              {activeTab === 'students' && (
                <StudentsTab
                  ownerId={user.uid}
                  students={students}
                  programs={programs}
                  attendance={attendance}
                  vouchers={vouchers}
                  beltTests={beltTests}
                  onToast={showToast}
                />
              )}

              {activeTab === 'attendance' && (
                <AttendanceTab
                  ownerId={user.uid}
                  students={students}
                  programs={programs}
                  attendance={attendance}
                  reminderRules={reminderRules}
                  onToast={showToast}
                />
              )}

              {activeTab === 'vouchers' && (
                <FeeVouchersTab
                  ownerId={user.uid}
                  students={students}
                  programs={programs}
                  vouchers={vouchers}
                  reminderRules={reminderRules}
                  onToast={showToast}
                />
              )}

              {activeTab === 'programs' && (
                <ProgramsTab
                  ownerId={user.uid}
                  programs={programs}
                  students={students}
                  onToast={showToast}
                />
              )}

              {activeTab === 'beltTests' && (
                <BeltTestsTab
                  ownerId={user.uid}
                  beltTests={beltTests}
                  students={students}
                  attendance={attendance}
                  vouchers={vouchers}
                  whatsappCloudConfigured={whatsappCloudConfigured}
                  onToast={showToast}
                />
              )}

              {activeTab === 'forms' && (
                <GoogleFormsTab
                  ownerId={user.uid}
                  academyForms={academyForms}
                  programs={programs}
                  students={students}
                  workspaceToken={workspaceToken}
                  whatsappCloudConfigured={whatsappCloudConfigured}
                  onConnectGoogleForms={handleConnectGoogleForms}
                  onInvalidateToken={handleInvalidateWorkspaceToken}
                  onToast={showToast}
                />
              )}

              {activeTab === 'whatsapp' && (
                <WhatsAppAutomationTab
                  ownerId={user.uid}
                  students={students}
                  programs={programs}
                  attendance={attendance}
                  vouchers={vouchers}
                  beltTests={beltTests}
                  reminderRules={reminderRules}
                  messageLogs={messageLogs}
                  whatsappCloudConfigured={whatsappCloudConfigured}
                  onToast={showToast}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Toast Feedback */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-slate-900 text-white text-xs sm:text-sm font-medium px-4 py-3 rounded-lg shadow-lg border border-slate-800 max-w-sm no-print"
        >
          {toast}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <AcademyWorkspace />
    </ErrorBoundary>
  );
}
