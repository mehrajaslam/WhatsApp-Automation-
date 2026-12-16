import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  FileSpreadsheet,
  Plus,
  Link2,
  RefreshCw,
  Copy,
  Check,
  ExternalLink,
  MessageCircle,
  UserPlus,
  Download,
  Trash2,
  ShieldCheck,
  AlertTriangle,
  ListChecks,
  Inbox,
  Send,
} from 'lucide-react';
import {
  doc,
  setDoc,
  deleteDoc,
  serverTimestamp,
} from 'firebase/firestore';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  appendQuestionToGoogleForm,
  buildPresetQuestions,
  createAcademyGoogleForm,
  extractGoogleFormId,
  fetchGoogleForm,
  fetchGoogleFormResponses,
  GoogleFormsAuthError,
  type FormQuestionDraft,
  type GoogleFormResource,
  type GoogleFormResponseItem,
} from '../lib/googleForms';
import {
  buildWhatsappLink,
  logWhatsappMessage,
  sendViaServerOrFallback,
} from '../lib/whatsapp';
import {
  BELT_RANKS,
  type AcademyForm,
  type AcademyFormCategory,
  type Student,
  type TrainingProgram,
} from '../types/academy';

interface GoogleFormsTabProps {
  ownerId: string;
  academyForms: AcademyForm[];
  programs: TrainingProgram[];
  students: Student[];
  workspaceToken: string | null;
  whatsappCloudConfigured: boolean;
  onConnectGoogleForms: () => Promise<string | null>;
  onInvalidateToken: () => void;
  onToast: (msg: string) => void;
}

const CATEGORY_LABELS: Record<AcademyFormCategory, string> = {
  admission: 'Athlete Admission',
  belt_test_consent: 'Belt Test Consent',
  medical_waiver: 'Medical & Waiver',
  parent_feedback: 'Parent Feedback',
  custom: 'Custom Academy Form',
};

function sanitizeDocId(raw: string): string {
  return raw.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 120);
}

function escapeCsvCell(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export const GoogleFormsTab: React.FC<GoogleFormsTabProps> = ({
  ownerId,
  academyForms,
  programs,
  students,
  workspaceToken,
  whatsappCloudConfigured,
  onConnectGoogleForms,
  onInvalidateToken,
  onToast,
}) => {
  const [connecting, setConnecting] = useState(false);
  const [authBanner, setAuthBanner] = useState<string | null>(null);

  const [selectedFormDocId, setSelectedFormDocId] = useState<string | null>(null);
  const [liveForm, setLiveForm] = useState<GoogleFormResource | null>(null);
  const [responses, setResponses] = useState<GoogleFormResponseItem[]>([]);
  const [loadingDetails, setLoadingDetails] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [copiedUri, setCopiedUri] = useState(false);

  // Create form modal
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [createCategory, setCreateCategory] = useState<AcademyFormCategory>('admission');
  const [createTitle, setCreateTitle] = useState(
    'Pak & World Strikers TKD — Athlete Admission Form'
  );
  const [createDescription, setCreateDescription] = useState('');
  const [createProgramId, setCreateProgramId] = useState('');
  const [creatingForm, setCreatingForm] = useState(false);

  // Link existing form modal
  const [showLinkModal, setShowLinkModal] = useState(false);
  const [linkInput, setLinkInput] = useState('');
  const [linkCategory, setLinkCategory] = useState<AcademyFormCategory>('admission');
  const [linkProgramId, setLinkProgramId] = useState('');
  const [linkingForm, setLinkingForm] = useState(false);

  // Add question modal + explicit confirmation state
  const [showAddQuestionModal, setShowAddQuestionModal] = useState(false);
  const [newQuestionDraft, setNewQuestionDraft] = useState<FormQuestionDraft>({
    title: '',
    description: '',
    required: true,
    type: 'short_text',
    options: ['Yes', 'No'],
  });
  const [newOptionsText, setNewOptionsText] = useState('Yes\nNo');
  const [pendingQuestionConfirm, setPendingQuestionConfirm] =
    useState<FormQuestionDraft | null>(null);
  const [savingQuestion, setSavingQuestion] = useState(false);

  // Unlink confirmation modal
  const [pendingUnlinkForm, setPendingUnlinkForm] = useState<AcademyForm | null>(null);
  const [unlinking, setUnlinking] = useState(false);

  // WhatsApp share drawer/panel for selected form
  const [shareStudentId, setShareStudentId] = useState('');
  const [shareTargetPhone, setShareTargetPhone] = useState('');
  const [shareRecipientName, setShareRecipientName] = useState('Parent / Athlete');
  const [shareMessage, setShareMessage] = useState('');
  const [sendingShare, setSendingShare] = useState(false);

  // Import response -> Student roster confirmation modal
  const [importDraft, setImportDraft] = useState<{
    rollNo: string;
    studentName: string;
    parentName: string;
    parentWhatsapp: string;
    athleteWhatsapp: string;
    beltRank: string;
    programId: string;
    monthlyFee: number;
    notes: string;
  } | null>(null);
  const [importingStudent, setImportingStudent] = useState(false);

  const selectedForm = useMemo(
    () => academyForms.find((f) => f.id === selectedFormDocId) || academyForms[0] || null,
    [academyForms, selectedFormDocId]
  );

  useEffect(() => {
    if (!selectedFormDocId && academyForms.length > 0) {
      setSelectedFormDocId(academyForms[0].id);
    }
  }, [academyForms, selectedFormDocId]);

  const handleCategoryChange = (cat: AcademyFormCategory) => {
    setCreateCategory(cat);
    const preset = buildPresetQuestions(cat, programs);
    setCreateDescription(preset.description);
    if (cat === 'admission') {
      setCreateTitle('Pak & World Strikers TKD — Athlete Admission Form');
    } else if (cat === 'belt_test_consent') {
      setCreateTitle('Pak & World Strikers TKD — Belt Promotion Consent Form');
    } else if (cat === 'medical_waiver') {
      setCreateTitle('Pak & World Strikers TKD — Medical & Safety Waiver');
    } else if (cat === 'parent_feedback') {
      setCreateTitle('Pak & World Strikers TKD — Parent Schedule & Feedback');
    } else {
      setCreateTitle('Pak & World Strikers TKD — Academy Data Form');
    }
  };

  useEffect(() => {
    const preset = buildPresetQuestions('admission', programs);
    setCreateDescription(preset.description);
  }, [programs]);

  const loadSelectedFormDetails = useCallback(async () => {
    if (!workspaceToken || !selectedForm) {
      setLiveForm(null);
      setResponses([]);
      return;
    }
    setLoadingDetails(true);
    setDetailError(null);
    try {
      const [formObj, formResponses] = await Promise.all([
        fetchGoogleForm(workspaceToken, selectedForm.formId),
        fetchGoogleFormResponses(workspaceToken, selectedForm.formId),
      ]);
      setLiveForm(formObj);
      setResponses(formResponses);
    } catch (err) {
      if (err instanceof GoogleFormsAuthError) {
        onInvalidateToken();
        setAuthBanner(err.message);
      } else {
        setDetailError(
          err instanceof Error ? err.message : 'Unable to load Google Form details.'
        );
      }
    } finally {
      setLoadingDetails(false);
    }
  }, [workspaceToken, selectedForm, onInvalidateToken]);

  useEffect(() => {
    loadSelectedFormDetails();
  }, [loadSelectedFormDetails]);

  useEffect(() => {
    if (!selectedForm) return;
    const linkUrl = liveForm?.responderUri || selectedForm.responderUri;
    setShareMessage(
      `Assalam o Alaikum ${shareRecipientName || 'Parent'}, please complete the secure ${selectedForm.title} for Pak & World Strikers Taekwondo Academy using this official Google Form link:\n${linkUrl}`
    );
  }, [selectedForm, liveForm, shareRecipientName]);

  const handleAuthorizeClick = async () => {
    setConnecting(true);
    setAuthBanner(null);
    try {
      const token = await onConnectGoogleForms();
      if (!token) {
        setAuthBanner(
          'Google sign-in completed, but Google Forms permission was not returned. Please accept Google Forms access in the prompt.'
        );
      } else {
        onToast('Google Forms connected securely.');
      }
    } catch (err) {
      setAuthBanner(
        err instanceof Error
          ? err.message
          : 'Sign-in was cancelled or blocked. Please allow pop-ups and try again.'
      );
    } finally {
      setConnecting(false);
    }
  };

  const handleCreateGoogleForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceToken) return;
    if (!createTitle.trim()) {
      onToast('Please enter a form title.');
      return;
    }
    setCreatingForm(true);
    try {
      const preset = buildPresetQuestions(createCategory, programs);
      const created = await createAcademyGoogleForm({
        accessToken: workspaceToken,
        title: createTitle.trim(),
        description: createDescription.trim() || preset.description,
        questions: preset.questions,
      });

      const linkedProgram = programs.find((p) => p.id === createProgramId) || null;
      const docId = sanitizeDocId(`${ownerId.slice(0, 12)}_${created.formId}`);

      try {
        await setDoc(doc(db, 'academyForms', docId), {
          ownerId,
          formId: created.formId,
          title: (created.info?.title || createTitle).slice(0, 140),
          category: createCategory,
          responderUri: created.responderUri.slice(0, 500),
          linkedProgramId: linkedProgram?.id || '',
          linkedProgramName: linkedProgram?.name.slice(0, 120) || '',
          notes: `Created via Google Forms API (${preset.questions.length} fields)`.slice(0, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `academyForms/${docId}`);
      }

      setSelectedFormDocId(docId);
      setShowCreateModal(false);
      onToast('Created secure Google Form and saved it to your academy.');
    } catch (err) {
      if (err instanceof GoogleFormsAuthError) {
        onInvalidateToken();
        setAuthBanner(err.message);
      } else {
        onToast(err instanceof Error ? err.message : 'Failed to create Google Form.');
      }
    } finally {
      setCreatingForm(false);
    }
  };

  const handleLinkExistingForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!workspaceToken) return;
    const extracted = extractGoogleFormId(linkInput);
    if (!extracted.formId) {
      onToast(extracted.error || 'Invalid Google Form ID or URL.');
      return;
    }

    setLinkingForm(true);
    try {
      const fetched = await fetchGoogleForm(workspaceToken, extracted.formId);
      const linkedProgram = programs.find((p) => p.id === linkProgramId) || null;
      const docId = sanitizeDocId(`${ownerId.slice(0, 12)}_${fetched.formId}`);

      try {
        await setDoc(doc(db, 'academyForms', docId), {
          ownerId,
          formId: fetched.formId,
          title: (fetched.info?.title || 'Linked Academy Google Form').slice(0, 140),
          category: linkCategory,
          responderUri: (
            fetched.responderUri ||
            `https://docs.google.com/forms/d/${encodeURIComponent(fetched.formId)}/viewform`
          ).slice(0, 500),
          linkedProgramId: linkedProgram?.id || '',
          linkedProgramName: linkedProgram?.name.slice(0, 120) || '',
          notes: 'Linked existing Google Form'.slice(0, 300),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `academyForms/${docId}`);
      }

      setSelectedFormDocId(docId);
      setLinkInput('');
      setShowLinkModal(false);
      onToast(`Linked "${fetched.info?.title || fetched.formId}".`);
    } catch (err) {
      if (err instanceof GoogleFormsAuthError) {
        onInvalidateToken();
        setAuthBanner(err.message);
      } else {
        onToast(
          err instanceof Error
            ? err.message
            : 'Unable to access that Google Form. Make sure your signed-in account owns or has edit access to it.'
        );
      }
    } finally {
      setLinkingForm(false);
    }
  };

  const handlePrepareAddQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newQuestionDraft.title.trim()) {
      onToast('Question label is required.');
      return;
    }
    const parsedOptions = newOptionsText
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);

    setPendingQuestionConfirm({
      ...newQuestionDraft,
      title: newQuestionDraft.title.trim(),
      description: newQuestionDraft.description?.trim() || '',
      options:
        newQuestionDraft.type === 'radio' || newQuestionDraft.type === 'checkbox'
          ? parsedOptions.length > 0
            ? parsedOptions
            : ['Yes', 'No']
          : undefined,
    });
  };

  const handleConfirmedAddQuestion = async () => {
    if (!workspaceToken || !selectedForm || !pendingQuestionConfirm) return;
    setSavingQuestion(true);
    try {
      const insertIndex = liveForm?.items?.length || 0;
      const updated = await appendQuestionToGoogleForm({
        accessToken: workspaceToken,
        formId: selectedForm.formId,
        question: pendingQuestionConfirm,
        insertIndex,
      });
      setLiveForm(updated);
      setPendingQuestionConfirm(null);
      setShowAddQuestionModal(false);
      setNewQuestionDraft({
        title: '',
        description: '',
        required: true,
        type: 'short_text',
        options: ['Yes', 'No'],
      });
      onToast('Added new question to your Google Form.');
    } catch (err) {
      if (err instanceof GoogleFormsAuthError) {
        onInvalidateToken();
        setAuthBanner(err.message);
      } else {
        onToast(err instanceof Error ? err.message : 'Failed to update Google Form.');
      }
    } finally {
      setSavingQuestion(false);
    }
  };

  const handleConfirmUnlinkForm = async () => {
    if (!pendingUnlinkForm) return;
    setUnlinking(true);
    try {
      try {
        await deleteDoc(doc(db, 'academyForms', pendingUnlinkForm.id));
      } catch (fsErr) {
        handleFirestoreError(
          fsErr,
          OperationType.DELETE,
          `academyForms/${pendingUnlinkForm.id}`
        );
      }
      if (selectedFormDocId === pendingUnlinkForm.id) {
        setSelectedFormDocId(null);
      }
      onToast(`Unlinked "${pendingUnlinkForm.title}" from the academy portal.`);
      setPendingUnlinkForm(null);
    } finally {
      setUnlinking(false);
    }
  };

  const handleCopyResponderUri = async () => {
    const uri = liveForm?.responderUri || selectedForm?.responderUri;
    if (!uri) return;
    try {
      await navigator.clipboard.writeText(uri);
      setCopiedUri(true);
      setTimeout(() => setCopiedUri(false), 2000);
      onToast('Copied secure Google Form link.');
    } catch {
      onToast('Unable to copy link automatically.');
    }
  };

  const handleSelectShareStudent = (stuId: string) => {
    setShareStudentId(stuId);
    const stu = students.find((s) => s.id === stuId);
    if (stu) {
      setShareTargetPhone(stu.parentWhatsapp);
      setShareRecipientName(stu.parentName);
    }
  };

  const handleSendFormWhatsapp = async () => {
    if (!shareTargetPhone.trim() || !shareMessage.trim()) {
      onToast('Select an athlete or enter a WhatsApp number.');
      return;
    }
    setSendingShare(true);
    try {
      const result = await sendViaServerOrFallback(shareTargetPhone, shareMessage);
      await logWhatsappMessage({
        ownerId,
        studentId: shareStudentId,
        recipientName: shareRecipientName || 'Parent / Athlete',
        recipientPhone: shareTargetPhone,
        direction: 'outbound',
        category: 'custom',
        messageText: shareMessage,
        deliveryMode: result.deliveredVia,
        status: 'sent',
      });
      onToast(
        result.deliveredVia === 'cloud_api'
          ? `Sent Google Form link via WhatsApp Cloud API to ${shareRecipientName}.`
          : `Logged WhatsApp form invite for ${shareRecipientName}. Use the link button to open WhatsApp.`
      );
    } finally {
      setSendingShare(false);
    }
  };

  const questionList = useMemo(() => {
    const items = liveForm?.items || [];
    return items
      .filter((item) => item.questionItem?.question?.questionId)
      .map((item) => ({
        questionId: item.questionItem!.question.questionId,
        title: item.title || 'Untitled Question',
        required: Boolean(item.questionItem?.question?.required),
        type: item.questionItem?.question?.choiceQuestion
          ? item.questionItem.question.choiceQuestion.type
          : item.questionItem?.question?.textQuestion?.paragraph
          ? 'PARAGRAPH'
          : 'SHORT_TEXT',
      }));
  }, [liveForm]);

  const getAnswerText = (resp: GoogleFormResponseItem, questionId: string): string => {
    const ans = resp.answers?.[questionId];
    if (!ans?.textAnswers?.answers?.length) return '';
    return ans.textAnswers.answers.map((a) => a.value).join(', ');
  };

  const openImportModalFromResponse = (resp: GoogleFormResponseItem) => {
    const entries = questionList.map((q) => ({
      label: q.title.toLowerCase(),
      value: getAnswerText(resp, q.questionId),
    }));

    const findField = (keywords: string[]): string => {
      const match = entries.find((e) => keywords.some((kw) => e.label.includes(kw)));
      return match?.value || '';
    };

    const studentName = findField(['athlete full name', 'student name', 'athlete name', 'name']);
    const parentName = findField(['parent', 'guardian', 'father', 'mother']);
    const parentWhatsapp = findField(['parent whatsapp', 'whatsapp', 'phone', 'mobile', 'emergency']);
    const athleteWhatsapp = findField(['athlete whatsapp']);
    const beltText = findField(['belt']);
    const batchText = findField(['batch', 'program', 'schedule']);
    const medicalText = findField(['medical', 'allerg', 'notes', 'injury']);

    const matchedBelt =
      BELT_RANKS.find((b) => beltText.toLowerCase().includes(b.toLowerCase())) || 'White Belt';
    const matchedProgram =
      programs.find(
        (p) =>
          p.id === selectedForm?.linkedProgramId ||
          batchText.toLowerCase().includes(p.name.toLowerCase())
      ) || programs[0];

    const nextNumber = students.length + 1;
    const defaultRoll = `PWS-${String(nextNumber).padStart(3, '0')}`;

    setImportDraft({
      rollNo: defaultRoll,
      studentName: studentName.slice(0, 120),
      parentName: parentName.slice(0, 120),
      parentWhatsapp: parentWhatsapp.slice(0, 32),
      athleteWhatsapp: athleteWhatsapp.slice(0, 32),
      beltRank: matchedBelt,
      programId: matchedProgram?.id || '',
      monthlyFee: 3500,
      notes: medicalText
        ? `From Google Form: ${medicalText}`.slice(0, 400)
        : `Imported from Google Form (${selectedForm?.title || 'Admission'})`.slice(0, 400),
    });
  };

  const handleConfirmImportStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!importDraft) return;
    if (!importDraft.programId) {
      onToast('Please select a training program before importing.');
      return;
    }
    if (!importDraft.studentName.trim() || !importDraft.parentName.trim() || importDraft.parentWhatsapp.trim().length < 7) {
      onToast('Athlete name, parent name, and valid WhatsApp number are required.');
      return;
    }

    const program = programs.find((p) => p.id === importDraft.programId);
    if (!program) {
      onToast('Selected training batch not found.');
      return;
    }

    setImportingStudent(true);
    try {
      const stuDocId = sanitizeDocId(`stu_${Date.now()}_${importDraft.rollNo}`);
      try {
        await setDoc(doc(db, 'students', stuDocId), {
          ownerId,
          rollNo: importDraft.rollNo.trim().slice(0, 32),
          studentName: importDraft.studentName.trim().slice(0, 120),
          parentName: importDraft.parentName.trim().slice(0, 120),
          parentWhatsapp: importDraft.parentWhatsapp.trim().slice(0, 32),
          athleteWhatsapp: importDraft.athleteWhatsapp.trim().slice(0, 32),
          beltRank: importDraft.beltRank.slice(0, 60),
          programId: program.id,
          programName: program.name.slice(0, 120),
          monthlyFee: Number(importDraft.monthlyFee) || 0,
          status: 'active',
          notes: importDraft.notes.trim().slice(0, 400),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } catch (fsErr) {
        handleFirestoreError(fsErr, OperationType.CREATE, `students/${stuDocId}`);
      }
      onToast(`Added ${importDraft.studentName} (${importDraft.rollNo}) to Students roster.`);
      setImportDraft(null);
    } finally {
      setImportingStudent(false);
    }
  };

  const handleExportResponsesCsv = () => {
    if (responses.length === 0 || !selectedForm) {
      onToast('No submitted responses available to export.');
      return;
    }
    const headers = ['Submitted At', ...questionList.map((q) => q.title)];
    const rows = responses.map((resp) => [
      resp.lastSubmittedTime || resp.createTime || '',
      ...questionList.map((q) => getAnswerText(resp, q.questionId)),
    ]);

    const csvContent = [headers, ...rows]
      .map((row) => row.map((cell) => escapeCsvCell(String(cell))).join(','))
      .join('\r\n');

    const blob = new Blob(['\uFEFF' + csvContent], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const slug = selectedForm.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40);
    link.href = url;
    link.setAttribute('download', `google-form-${slug}-responses.csv`);
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    onToast(`Exported ${responses.length} form responses to CSV.`);
  };

  // Signed-out / missing Workspace token view (never show mock/fake Workspace data)
  if (!workspaceToken) {
    return (
      <div className="bg-white border border-slate-200 rounded-xl p-8 max-w-2xl mx-auto mt-4">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-slate-900 text-white flex items-center justify-center shrink-0">
            <ShieldCheck className="w-6 h-6 text-red-500" />
          </div>
          <div className="flex-1">
            <h2 className="text-xl font-bold text-slate-900">
              Connect Google Forms for Secure Academy Data
            </h2>
            <p className="text-sm text-slate-600 mt-2 leading-relaxed">
              Sign in with Google to authorize direct access to Google Forms. Once connected, you can create official athlete admission, belt promotion consent, and medical waiver forms, share links with parents on WhatsApp, and review live submissions inside your portal without storing raw access tokens in browser storage.
            </p>

            {authBanner && (
              <div className="mt-4 p-3 rounded-lg bg-amber-50 border border-amber-200 text-xs text-amber-800 flex items-start gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                <span>{authBanner}</span>
              </div>
            )}

            <div className="mt-6 flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleAuthorizeClick}
                disabled={connecting}
                className="inline-flex items-center gap-3 px-5 py-2.5 rounded-lg border border-slate-300 bg-white text-slate-800 text-sm font-semibold hover:bg-slate-50 disabled:opacity-60 transition-colors cursor-pointer shadow-xs"
              >
                <svg className="w-4 h-4 shrink-0" viewBox="0 0 48 48" aria-hidden="true">
                  <path
                    fill="#EA4335"
                    d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z"
                  />
                  <path
                    fill="#4285F4"
                    d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z"
                  />
                  <path
                    fill="#34A853"
                    d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z"
                  />
                </svg>
                <span>{connecting ? 'Connecting Google Forms...' : 'Sign in with Google'}</span>
              </button>
              <span className="text-xs text-slate-500">
                Uses Google Forms API with your explicit account permission.
              </span>
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Top Toolbar */}
      <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h2 className="text-base font-bold text-slate-900">
            Secure Google Forms Intake &amp; Parent Consent
          </h2>
          <p className="text-xs text-slate-500 mt-0.5">
            Create encrypted Google Forms for admissions, belt tests, and medical waivers, share them on WhatsApp, and import verified submissions to your roster.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => setShowLinkModal(true)}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Link2 className="w-4 h-4" />
            Link Existing Form
          </button>
          <button
            type="button"
            onClick={() => setShowCreateModal(true)}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors cursor-pointer whitespace-nowrap"
          >
            <Plus className="w-4 h-4" />
            Create Academy Form
          </button>
        </div>
      </div>

      {academyForms.length === 0 ? (
        <div className="bg-white border border-slate-200 rounded-xl p-10 text-center">
          <FileSpreadsheet className="w-10 h-10 text-slate-300 mx-auto mb-3" />
          <h3 className="text-base font-semibold text-slate-900">
            No Google Forms Connected Yet
          </h3>
          <p className="text-sm text-slate-500 mt-1 max-w-md mx-auto">
            Create a ready-to-use Athlete Admission or Belt Promotion Consent form in one click, or link an existing Google Form you already own.
          </p>
          <div className="mt-5 flex flex-wrap justify-center gap-3">
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 transition-colors cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              Create Admission Form
            </button>
            <button
              type="button"
              onClick={() => setShowLinkModal(true)}
              className="inline-flex items-center gap-2 px-4 py-2 rounded-lg border border-slate-300 bg-white text-slate-700 text-sm font-medium hover:bg-slate-50 transition-colors cursor-pointer"
            >
              <Link2 className="w-4 h-4" />
              Link Existing Form ID
            </button>
          </div>
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Connected Forms List */}
          <div className="lg:col-span-4 space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-slate-500 px-1">
              Connected Forms ({academyForms.length})
            </div>
            <div className="space-y-2.5">
              {academyForms.map((formItem) => {
                const isSelected = selectedForm?.id === formItem.id;
                return (
                  <div
                    key={formItem.id}
                    className={`rounded-xl border p-4 transition-colors cursor-pointer ${
                      isSelected
                        ? 'bg-slate-900 text-white border-slate-900'
                        : 'bg-white text-slate-900 border-slate-200 hover:border-slate-300'
                    }`}
                    onClick={() => setSelectedFormDocId(formItem.id)}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className={`text-[11px] font-semibold uppercase tracking-wider ${
                            isSelected ? 'text-red-400' : 'text-red-600'
                          }`}
                        >
                          {CATEGORY_LABELS[formItem.category] || 'Academy Form'}
                        </div>
                        <div className="text-sm font-semibold mt-0.5 truncate">
                          {formItem.title}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setPendingUnlinkForm(formItem);
                        }}
                        aria-label={`Unlink ${formItem.title}`}
                        className={`p-1.5 rounded-lg transition-colors cursor-pointer shrink-0 ${
                          isSelected
                            ? 'text-slate-400 hover:text-white hover:bg-slate-800'
                            : 'text-slate-400 hover:text-red-600 hover:bg-slate-100'
                        }`}
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                    {formItem.linkedProgramName && (
                      <div
                        className={`text-xs mt-2 truncate ${
                          isSelected ? 'text-slate-300' : 'text-slate-500'
                        }`}
                      >
                        Batch: {formItem.linkedProgramName}
                      </div>
                    )}
                    <div
                      className={`text-[11px] font-mono mt-2 truncate ${
                        isSelected ? 'text-slate-400' : 'text-slate-400'
                      }`}
                    >
                      ID: {formItem.formId}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Right Column: Live Form Details, WhatsApp Share, Questions & Responses */}
          {selectedForm && (
            <div className="lg:col-span-8 space-y-6">
              {/* Form Overview & Actions */}
              <div className="bg-white border border-slate-200 rounded-xl p-5 space-y-4">
                <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
                  <div className="min-w-0">
                    <div className="text-xs font-semibold uppercase tracking-wider text-red-600">
                      {CATEGORY_LABELS[selectedForm.category]}
                    </div>
                    <h3 className="text-lg font-bold text-slate-900 mt-0.5">
                      {liveForm?.info?.title || selectedForm.title}
                    </h3>
                    {liveForm?.info?.description && (
                      <p className="text-xs text-slate-600 mt-1 leading-relaxed">
                        {liveForm.info.description}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-wrap items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={loadSelectedFormDetails}
                      disabled={loadingDetails}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer"
                    >
                      <RefreshCw
                        className={`w-3.5 h-3.5 ${loadingDetails ? 'animate-spin' : ''}`}
                      />
                      Refresh
                    </button>
                    <button
                      type="button"
                      onClick={() => setShowAddQuestionModal(true)}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add Field
                    </button>
                    <a
                      href={`https://docs.google.com/forms/d/${encodeURIComponent(
                        selectedForm.formId
                      )}/edit`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-slate-900 text-white text-xs font-medium hover:bg-slate-800"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Edit in Google Forms
                    </a>
                  </div>
                </div>

                {/* Shareable Responder Link */}
                <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                      Official Parent / Athlete Submission Link
                    </div>
                    <div className="text-xs font-mono text-slate-700 truncate mt-0.5">
                      {liveForm?.responderUri || selectedForm.responderUri}
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <button
                      type="button"
                      onClick={handleCopyResponderUri}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                    >
                      {copiedUri ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      {copiedUri ? 'Copied' : 'Copy Link'}
                    </button>
                    <a
                      href={liveForm?.responderUri || selectedForm.responderUri}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50"
                    >
                      <ExternalLink className="w-3.5 h-3.5" />
                      Open Form
                    </a>
                  </div>
                </div>

                {/* Quick WhatsApp Form Invite */}
                <div className="border-t border-slate-100 pt-4 space-y-3">
                  <div className="text-xs font-semibold text-slate-800 flex items-center gap-2">
                    <MessageCircle className="w-4 h-4 text-emerald-700" />
                    Send Form Link via WhatsApp
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <select
                      value={shareStudentId}
                      onChange={(e) => handleSelectShareStudent(e.target.value)}
                      aria-label="Pick enrolled athlete parent to send form"
                      className="px-3 py-2 text-xs border border-slate-200 rounded-lg bg-white text-slate-700"
                    >
                      <option value="">Select Enrolled Parent (Optional)...</option>
                      {students.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.studentName} — {s.parentName} ({s.parentWhatsapp})
                        </option>
                      ))}
                    </select>
                    <input
                      type="text"
                      value={shareTargetPhone}
                      onChange={(e) => setShareTargetPhone(e.target.value)}
                      placeholder="Parent WhatsApp (e.g. 0300-1234567)"
                      className="px-3 py-2 text-xs font-mono border border-slate-200 rounded-lg text-slate-800"
                    />
                  </div>
                  <textarea
                    rows={2}
                    value={shareMessage}
                    onChange={(e) => setShareMessage(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-200 rounded-lg text-slate-800"
                  />
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-[11px] text-slate-500">
                      {whatsappCloudConfigured
                        ? 'WhatsApp Cloud API ready for direct send.'
                        : 'Logs to Message History and provides instant WhatsApp send link.'}
                    </span>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleSendFormWhatsapp}
                        disabled={sendingShare || !shareTargetPhone.trim()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-emerald-700 text-white text-xs font-medium hover:bg-emerald-800 disabled:opacity-50 cursor-pointer"
                      >
                        <Send className="w-3.5 h-3.5" />
                        {sendingShare ? 'Logging...' : 'Log & Send'}
                      </button>
                      {shareTargetPhone.trim() && (
                        <a
                          href={buildWhatsappLink(shareTargetPhone, shareMessage)}
                          target="_blank"
                          rel="noopener noreferrer"
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-700 text-emerald-800 text-xs font-medium hover:bg-emerald-50"
                        >
                          <ExternalLink className="w-3.5 h-3.5" />
                          Open WhatsApp
                        </a>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Form Fields Summary */}
              {liveForm && (
                <div className="bg-white border border-slate-200 rounded-xl p-5">
                  <div className="flex items-center justify-between mb-3">
                    <h4 className="text-sm font-semibold text-slate-900 flex items-center gap-2">
                      <ListChecks className="w-4 h-4 text-slate-500" />
                      Form Questions ({questionList.length})
                    </h4>
                  </div>
                  {questionList.length === 0 ? (
                    <p className="text-xs text-slate-500">
                      This Google Form has no questions yet. Click &quot;Add Field&quot; to add fields.
                    </p>
                  ) : (
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {questionList.map((q, idx) => (
                        <div
                          key={q.questionId}
                          className="border border-slate-200 rounded-lg px-3 py-2 flex items-center justify-between gap-2 text-xs"
                        >
                          <span className="font-medium text-slate-800 truncate">
                            <span className="font-mono text-slate-400 mr-1.5">
                              {idx + 1}.
                            </span>
                            {q.title}
                          </span>
                          <span className="text-[10px] font-mono uppercase text-slate-500 shrink-0">
                            {q.type}
                            {q.required ? ' *' : ''}
                          </span>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {/* Live Submitted Responses Table */}
              <div className="bg-white border border-slate-200 rounded-xl overflow-hidden">
                <div className="px-5 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
                  <div>
                    <h4 className="text-sm font-semibold text-slate-900">
                      Submitted Responses ({responses.length})
                    </h4>
                    <p className="text-xs text-slate-500">
                      Live submissions retrieved securely from Google Forms.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleExportResponsesCsv}
                    disabled={responses.length === 0}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 bg-white text-xs font-medium text-slate-700 hover:bg-slate-50 disabled:opacity-50 cursor-pointer shrink-0"
                  >
                    <Download className="w-3.5 h-3.5" />
                    Export Responses CSV
                  </button>
                </div>

                {detailError && (
                  <div className="p-4 bg-red-50 border-b border-red-200 text-xs text-red-700">
                    {detailError}
                  </div>
                )}

                {loadingDetails ? (
                  <div className="p-8 space-y-3">
                    <div className="h-10 bg-slate-100 rounded animate-pulse" />
                    <div className="h-10 bg-slate-100 rounded animate-pulse" />
                    <div className="h-10 bg-slate-100 rounded animate-pulse" />
                  </div>
                ) : responses.length === 0 ? (
                  <div className="p-10 text-center">
                    <Inbox className="w-8 h-8 text-slate-300 mx-auto mb-2" />
                    <div className="text-sm font-medium text-slate-700">
                      No submissions received yet
                    </div>
                    <p className="text-xs text-slate-500 mt-1">
                      Share the official submission link with parents via WhatsApp and click Refresh once they submit.
                    </p>
                  </div>
                ) : (
                  <div className="overflow-x-auto">
                    <table className="w-full text-left border-collapse">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-50 text-[11px] font-semibold uppercase tracking-wider text-slate-500">
                          <th className="py-3 px-4 whitespace-nowrap">Submitted</th>
                          {questionList.slice(0, 4).map((q) => (
                            <th key={q.questionId} className="py-3 px-4 max-w-[180px] truncate">
                              {q.title}
                            </th>
                          ))}
                          <th className="py-3 px-4 text-right whitespace-nowrap">Action</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 text-xs">
                        {responses.map((resp) => (
                          <tr key={resp.responseId} className="hover:bg-slate-50">
                            <td className="py-3 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                              {(resp.lastSubmittedTime || resp.createTime || '').slice(0, 10)}
                            </td>
                            {questionList.slice(0, 4).map((q) => (
                              <td
                                key={q.questionId}
                                className="py-3 px-4 text-slate-800 max-w-[180px] truncate"
                                title={getAnswerText(resp, q.questionId)}
                              >
                                {getAnswerText(resp, q.questionId) || '—'}
                              </td>
                            ))}
                            <td className="py-3 px-4 text-right whitespace-nowrap">
                              <button
                                type="button"
                                onClick={() => openImportModalFromResponse(resp)}
                                className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded border border-slate-300 text-slate-700 font-medium hover:bg-slate-100 cursor-pointer"
                              >
                                <UserPlus className="w-3.5 h-3.5 text-red-600" />
                                Import to Roster
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Create Academy Google Form Modal */}
      {showCreateModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Create New Academy Google Form
            </h3>
            <form onSubmit={handleCreateGoogleForm} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Form Purpose Template
                </label>
                <select
                  value={createCategory}
                  onChange={(e) =>
                    handleCategoryChange(e.target.value as AcademyFormCategory)
                  }
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="admission">Athlete Admission &amp; Emergency Contact</option>
                  <option value="belt_test_consent">Belt Promotion Test Consent &amp; Waiver</option>
                  <option value="medical_waiver">Medical Clearance &amp; Safety Waiver</option>
                  <option value="parent_feedback">Parent Feedback &amp; Timing Poll</option>
                  <option value="custom">Custom Academy Data Form</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Form Title
                </label>
                <input
                  type="text"
                  required
                  value={createTitle}
                  onChange={(e) => setCreateTitle(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Form Description
                </label>
                <textarea
                  rows={3}
                  value={createDescription}
                  onChange={(e) => setCreateDescription(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Default Linked Training Batch (Optional)
                </label>
                <select
                  value={createProgramId}
                  onChange={(e) => setCreateProgramId(e.target.value)}
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                >
                  <option value="">All Training Batches</option>
                  {programs.map((p) => (
                    <option key={p.id} value={p.id}>
                      {p.name} ({p.timeSlot})
                    </option>
                  ))}
                </select>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowCreateModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creatingForm}
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >
                  {creatingForm ? 'Creating in Google Forms...' : 'Create Google Form'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Link Existing Google Form Modal */}
      {showLinkModal && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Link an Existing Google Form
            </h3>
            <form onSubmit={handleLinkExistingForm} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Google Form Edit URL or Form ID
                </label>
                <input
                  type="text"
                  required
                  value={linkInput}
                  onChange={(e) => setLinkInput(e.target.value)}
                  placeholder="https://docs.google.com/forms/d/1BxiM.../edit or Form ID"
                  className="w-full px-3 py-2 text-xs font-mono border border-slate-300 rounded-lg"
                />
                <p className="text-[11px] text-slate-500 mt-1">
                  Use the edit URL (/forms/d/.../edit) or Form ID owned by your signed-in Google account.
                </p>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Category
                  </label>
                  <select
                    value={linkCategory}
                    onChange={(e) =>
                      setLinkCategory(e.target.value as AcademyFormCategory)
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="admission">Athlete Admission</option>
                    <option value="belt_test_consent">Belt Test Consent</option>
                    <option value="medical_waiver">Medical &amp; Waiver</option>
                    <option value="parent_feedback">Parent Feedback</option>
                    <option value="custom">Custom Form</option>
                  </select>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Linked Batch (Optional)
                  </label>
                  <select
                    value={linkProgramId}
                    onChange={(e) => setLinkProgramId(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">None</option>
                    {programs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowLinkModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={linkingForm}
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >
                  {linkingForm ? 'Connecting...' : 'Verify & Link Form'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add Question Modal */}
      {showAddQuestionModal && selectedForm && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <h3 className="text-lg font-bold text-slate-900">
              Add Question to Google Form
            </h3>
            <form onSubmit={handlePrepareAddQuestion} className="space-y-3">
              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Question Title
                </label>
                <input
                  type="text"
                  required
                  value={newQuestionDraft.title}
                  onChange={(e) =>
                    setNewQuestionDraft((prev) => ({ ...prev, title: e.target.value }))
                  }
                  placeholder="e.g. Uniform (Dobok) Size"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Helper Description (Optional)
                </label>
                <input
                  type="text"
                  value={newQuestionDraft.description || ''}
                  onChange={(e) =>
                    setNewQuestionDraft((prev) => ({
                      ...prev,
                      description: e.target.value,
                    }))
                  }
                  placeholder="e.g. Height in cm or standard size (120cm - 190cm)"
                  className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                />
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Field Type
                  </label>
                  <select
                    value={newQuestionDraft.type}
                    onChange={(e) =>
                      setNewQuestionDraft((prev) => ({
                        ...prev,
                        type: e.target.value as FormQuestionDraft['type'],
                      }))
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="short_text">Short Answer</option>
                    <option value="paragraph">Paragraph</option>
                    <option value="radio">Multiple Choice</option>
                    <option value="checkbox">Checkbox Consent</option>
                  </select>
                </div>

                <label className="flex items-center gap-2 text-xs font-medium text-slate-700 pt-6">
                  <input
                    type="checkbox"
                    checked={newQuestionDraft.required}
                    onChange={(e) =>
                      setNewQuestionDraft((prev) => ({
                        ...prev,
                        required: e.target.checked,
                      }))
                    }
                  />
                  Required Question
                </label>
              </div>

              {(newQuestionDraft.type === 'radio' ||
                newQuestionDraft.type === 'checkbox') && (
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Options (one per line)
                  </label>
                  <textarea
                    rows={3}
                    value={newOptionsText}
                    onChange={(e) => setNewOptionsText(e.target.value)}
                    className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                  />
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setShowAddQuestionModal(false)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 cursor-pointer"
                >
                  Review Change
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Dialog: Mutate Google Form via batchUpdate */}
      {pendingQuestionConfirm && selectedForm && (
        <div className="fixed inset-0 z-[60] bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Confirm Google Form Update
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  You are about to add a new {pendingQuestionConfirm.required ? 'required ' : ''}
                  question titled <span className="font-semibold">&quot;{pendingQuestionConfirm.title}&quot;</span> to the live Google Form <span className="font-semibold">&quot;{selectedForm.title}&quot;</span>.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingQuestionConfirm(null)}
                disabled={savingQuestion}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmedAddQuestion}
                disabled={savingQuestion}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {savingQuestion ? 'Updating Form...' : 'Confirm & Update Form'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Explicit Confirmation Dialog: Unlink Google Form */}
      {pendingUnlinkForm && (
        <div className="fixed inset-0 z-[60] bg-slate-950/70 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-md w-full p-6 space-y-4">
            <div className="flex items-start gap-3">
              <AlertTriangle className="w-5 h-5 text-red-600 shrink-0 mt-0.5" />
              <div>
                <h3 className="text-base font-bold text-slate-900">
                  Unlink Google Form?
                </h3>
                <p className="text-xs text-slate-600 mt-1">
                  Remove <span className="font-semibold">&quot;{pendingUnlinkForm.title}&quot;</span> from the Academy Portal list? Your form and existing responses remain safely stored in your Google account.
                </p>
              </div>
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setPendingUnlinkForm(null)}
                disabled={unlinking}
                className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleConfirmUnlinkForm}
                disabled={unlinking}
                className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 cursor-pointer"
              >
                {unlinking ? 'Removing...' : 'Confirm Unlink'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Import Google Form Response into Student Roster Modal */}
      {importDraft && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4">
          <div className="bg-white rounded-xl border border-slate-200 max-w-lg w-full p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <h3 className="text-lg font-bold text-slate-900">
              Review &amp; Import Athlete to Roster
            </h3>
            <form onSubmit={handleConfirmImportStudent} className="space-y-3">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Roll Number
                  </label>
                  <input
                    type="text"
                    required
                    value={importDraft.rollNo}
                    onChange={(e) =>
                      setImportDraft({ ...importDraft, rollNo: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Monthly Fee (PKR)
                  </label>
                  <input
                    type="number"
                    required
                    min={0}
                    value={importDraft.monthlyFee}
                    onChange={(e) =>
                      setImportDraft({
                        ...importDraft,
                        monthlyFee: Number(e.target.value),
                      })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Athlete Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={importDraft.studentName}
                    onChange={(e) =>
                      setImportDraft({ ...importDraft, studentName: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent / Guardian Name
                  </label>
                  <input
                    type="text"
                    required
                    value={importDraft.parentName}
                    onChange={(e) =>
                      setImportDraft({ ...importDraft, parentName: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Parent WhatsApp
                  </label>
                  <input
                    type="text"
                    required
                    value={importDraft.parentWhatsapp}
                    onChange={(e) =>
                      setImportDraft({ ...importDraft, parentWhatsapp: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Athlete WhatsApp (Optional)
                  </label>
                  <input
                    type="text"
                    value={importDraft.athleteWhatsapp}
                    onChange={(e) =>
                      setImportDraft({ ...importDraft, athleteWhatsapp: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Belt Rank
                  </label>
                  <select
                    value={importDraft.beltRank}
                    onChange={(e) =>
                      setImportDraft({ ...importDraft, beltRank: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    {BELT_RANKS.map((b) => (
                      <option key={b} value={b}>
                        {b}
                      </option>
                    ))}
                  </select>
                </div>
                <div>
                  <label className="block text-xs font-semibold text-slate-700 mb-1">
                    Assigned Training Batch
                  </label>
                  <select
                    required
                    value={importDraft.programId}
                    onChange={(e) =>
                      setImportDraft({ ...importDraft, programId: e.target.value })
                    }
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg bg-white"
                  >
                    <option value="">Select Batch...</option>
                    {programs.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name} ({p.timeSlot})
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-semibold text-slate-700 mb-1">
                  Notes / Medical Info
                </label>
                <textarea
                  rows={2}
                  value={importDraft.notes}
                  onChange={(e) =>
                    setImportDraft({ ...importDraft, notes: e.target.value })
                  }
                  className="w-full px-3 py-2 text-xs border border-slate-300 rounded-lg"
                />
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setImportDraft(null)}
                  className="px-4 py-2 rounded-lg border border-slate-300 text-sm font-medium text-slate-700 hover:bg-slate-50 cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={importingStudent}
                  className="px-4 py-2 rounded-lg bg-red-600 text-white text-sm font-medium hover:bg-red-700 disabled:opacity-50 cursor-pointer"
                >
                  {importingStudent ? 'Saving...' : 'Confirm & Add Athlete'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
