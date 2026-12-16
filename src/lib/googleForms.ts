import { BELT_RANKS, type AcademyFormCategory, type TrainingProgram } from '../types/academy';

export interface GoogleFormQuestionItem {
  itemId: string;
  title?: string;
  description?: string;
  questionItem?: {
    question: {
      questionId: string;
      required?: boolean;
      textQuestion?: { paragraph?: boolean };
      choiceQuestion?: {
        type: 'RADIO' | 'CHECKBOX' | 'DROP_DOWN';
        options: Array<{ value: string }>;
      };
    };
  };
}

export interface GoogleFormResource {
  formId: string;
  info: {
    title: string;
    description?: string;
    documentTitle?: string;
  };
  responderUri: string;
  linkedSheetId?: string;
  items?: GoogleFormQuestionItem[];
}

export interface GoogleFormAnswer {
  questionId: string;
  textAnswers?: {
    answers: Array<{ value: string }>;
  };
}

export interface GoogleFormResponseItem {
  responseId: string;
  createTime: string;
  lastSubmittedTime: string;
  respondentEmail?: string;
  answers?: Record<string, GoogleFormAnswer>;
}

export class GoogleFormsAuthError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.name = 'GoogleFormsAuthError';
    this.status = status;
  }
}

export function extractGoogleFormId(rawInput: string): {
  formId: string | null;
  error?: string;
} {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { formId: null, error: 'Please paste a Google Form edit URL or Form ID.' };
  }

  if (trimmed.includes('/forms/d/e/')) {
    return {
      formId: null,
      error:
        'That is a public responder link (/d/e/...). Please paste the Form ID or edit URL (/forms/d/<FORM_ID>/edit) instead.',
    };
  }

  const urlMatch = trimmed.match(/\/forms\/d\/([a-zA-Z0-9_-]{5,128})/);
  const candidate = urlMatch ? urlMatch[1] : trimmed;

  if (!/^[a-zA-Z0-9_-]{5,128}$/.test(candidate)) {
    return {
      formId: null,
      error: 'Invalid Google Form ID format. Use letters, numbers, hyphens, or underscores.',
    };
  }

  return { formId: candidate };
}

async function formsFetch<T>(
  url: string,
  accessToken: string,
  options?: RequestInit
): Promise<T> {
  const res = await fetch(url, {
    ...options,
    headers: {
      Authorization: `Bearer ${accessToken}`,
      'Content-Type': 'application/json',
      ...(options?.headers || {}),
    },
  });

  if (res.status === 401 || res.status === 403) {
    const body = await res.json().catch(() => ({}));
    const msg =
      body?.error?.message ||
      'Google Forms permission expired or is missing. Please sign in with Google again.';
    throw new GoogleFormsAuthError(msg, res.status);
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data?.error?.message || `Google Forms API error (${res.status})`);
  }
  return data as T;
}

export async function fetchGoogleForm(
  accessToken: string,
  formId: string
): Promise<GoogleFormResource> {
  const safeId = encodeURIComponent(formId.trim());
  return formsFetch<GoogleFormResource>(
    `https://forms.googleapis.com/v1/forms/${safeId}`,
    accessToken
  );
}

export async function fetchGoogleFormResponses(
  accessToken: string,
  formId: string
): Promise<GoogleFormResponseItem[]> {
  const safeId = encodeURIComponent(formId.trim());
  const data = await formsFetch<{ responses?: GoogleFormResponseItem[] }>(
    `https://forms.googleapis.com/v1/forms/${safeId}/responses`,
    accessToken
  );
  const list = data.responses || [];
  list.sort((a, b) =>
    (b.lastSubmittedTime || b.createTime || '').localeCompare(
      a.lastSubmittedTime || a.createTime || ''
    )
  );
  return list;
}

export interface FormQuestionDraft {
  title: string;
  description?: string;
  required: boolean;
  type: 'short_text' | 'paragraph' | 'radio' | 'checkbox';
  options?: string[];
}

export function buildPresetQuestions(
  category: AcademyFormCategory,
  programs: TrainingProgram[]
): { description: string; questions: FormQuestionDraft[] } {
  const activeBatchOptions =
    programs.length > 0
      ? programs
          .filter((p) => p.status === 'active')
          .map((p) => `${p.name} (${p.days} · ${p.timeSlot})`)
      : ['Junior Strikers (White-Green)', 'Senior Kyorugi & Poomsae', 'Black Belt Dan Squad'];

  if (category === 'admission') {
    return {
      description:
        'Official admission and emergency contact form for Pak & World Strikers Taekwondo Academy. All submissions are securely stored in Google Forms for coach verification.',
      questions: [
        {
          title: 'Athlete Full Name',
          description: 'Full name as shown on school record or B-Form/ID.',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Parent / Guardian Full Name',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Parent WhatsApp Number',
          description: 'Include country code or 03XX-XXXXXXX for attendance & fee voucher alerts.',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Athlete WhatsApp Number (Optional)',
          required: false,
          type: 'short_text',
        },
        {
          title: 'Date of Birth & Age',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Current Belt Rank',
          required: true,
          type: 'radio',
          options: [...BELT_RANKS],
        },
        {
          title: 'Preferred Training Batch',
          required: true,
          type: 'radio',
          options: activeBatchOptions,
        },
        {
          title: 'Medical Notes, Injuries, or Allergies',
          description: 'List any asthma, joint issues, or allergies coaches must know.',
          required: false,
          type: 'paragraph',
        },
        {
          title: 'Academy Conduct & Training Consent',
          required: true,
          type: 'checkbox',
          options: [
            'I confirm the details above are accurate and consent to Taekwondo training under Pak & World Strikers TKD Academy safety guidelines.',
          ],
        },
      ],
    };
  }

  if (category === 'belt_test_consent') {
    return {
      description:
        'Parent consent and grading registration form for Pak & World Strikers TKD Academy Belt Promotion Testing.',
      questions: [
        {
          title: 'Athlete Full Name',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Academy Roll Number (e.g. PWS-001)',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Parent / Guardian Name',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Parent WhatsApp Number',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Current Belt Rank',
          required: true,
          type: 'radio',
          options: [...BELT_RANKS],
        },
        {
          title: 'Parent Consent & Grading Fee Confirmation',
          required: true,
          type: 'checkbox',
          options: [
            'I approve my child participating in the Belt Promotion Test (Poomsae, Kyorugi & Board Breaking) and confirm grading fee clearance.',
          ],
        },
      ],
    };
  }

  if (category === 'medical_waiver') {
    return {
      description:
        'Confidential athlete health clearance, emergency contact, and sparring safety waiver for Pak & World Strikers TKD Academy.',
      questions: [
        {
          title: 'Athlete Full Name',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Parent / Emergency Contact Name & Relationship',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Emergency WhatsApp / Phone Number',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Blood Group & Existing Medical Conditions',
          required: true,
          type: 'paragraph',
        },
        {
          title: 'Emergency Care Authorization',
          required: true,
          type: 'checkbox',
          options: [
            'I authorize academy coaches to administer basic first aid and contact emergency medical services if required while notifying me immediately.',
          ],
        },
      ],
    };
  }

  if (category === 'parent_feedback') {
    return {
      description:
        'Schedule preference and training quality feedback for Pak & World Strikers TKD Academy parents and athletes.',
      questions: [
        {
          title: 'Parent or Athlete Name',
          required: true,
          type: 'short_text',
        },
        {
          title: 'Current Training Batch',
          required: true,
          type: 'radio',
          options: activeBatchOptions,
        },
        {
          title: 'Are current class timings convenient?',
          required: true,
          type: 'radio',
          options: [
            'Yes, current timings work well',
            'Prefer slightly earlier evening slot',
            'Prefer weekend / later evening slot',
          ],
        },
        {
          title: 'Suggestions or Questions for Head Coach',
          required: false,
          type: 'paragraph',
        },
      ],
    };
  }

  return {
    description: 'Secure data collection form for Pak & World Strikers Taekwondo Academy.',
    questions: [
      {
        title: 'Athlete / Parent Full Name',
        required: true,
        type: 'short_text',
      },
      {
        title: 'WhatsApp Contact Number',
        required: true,
        type: 'short_text',
      },
      {
        title: 'Details / Response',
        required: true,
        type: 'paragraph',
      },
    ],
  };
}

function buildCreateItemRequest(q: FormQuestionDraft, index: number) {
  let questionPayload: Record<string, unknown>;
  if (q.type === 'short_text' || q.type === 'paragraph') {
    questionPayload = {
      required: q.required,
      textQuestion: { paragraph: q.type === 'paragraph' },
    };
  } else {
    const cleanOptions = (q.options || ['Option 1'])
      .map((v) => v.trim())
      .filter(Boolean)
      .map((value) => ({ value }));
    questionPayload = {
      required: q.required,
      choiceQuestion: {
        type: q.type === 'checkbox' ? 'CHECKBOX' : 'RADIO',
        options: cleanOptions.length > 0 ? cleanOptions : [{ value: 'Yes' }],
        shuffle: false,
      },
    };
  }

  return {
    createItem: {
      item: {
        title: q.title,
        ...(q.description ? { description: q.description } : {}),
        questionItem: {
          question: questionPayload,
        },
      },
      location: { index },
    },
  };
}

export async function createAcademyGoogleForm(params: {
  accessToken: string;
  title: string;
  description: string;
  questions: FormQuestionDraft[];
}): Promise<GoogleFormResource> {
  const { accessToken, title, description, questions } = params;

  // Step 1: Create base form (Google Forms API only accepts info.title/documentTitle on create)
  const created = await formsFetch<GoogleFormResource>(
    'https://forms.googleapis.com/v1/forms',
    accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        info: {
          title: title.trim(),
          documentTitle: title.trim(),
        },
      }),
    }
  );

  // Step 2: Populate description and questions via batchUpdate
  const safeId = encodeURIComponent(created.formId.trim());
  const requests: Array<Record<string, unknown>> = [];

  if (description.trim()) {
    requests.push({
      updateFormInfo: {
        info: { description: description.trim() },
        updateMask: 'description',
      },
    });
  }

  questions.forEach((q, idx) => {
    requests.push(buildCreateItemRequest(q, idx));
  });

  if (requests.length > 0) {
    const updated = await formsFetch<{ form?: GoogleFormResource }>(
      `https://forms.googleapis.com/v1/forms/${safeId}:batchUpdate`,
      accessToken,
      {
        method: 'POST',
        body: JSON.stringify({
          includeFormInResponse: true,
          requests,
        }),
      }
    );
    if (updated.form) {
      return updated.form;
    }
  }

  return fetchGoogleForm(accessToken, created.formId);
}

export async function appendQuestionToGoogleForm(params: {
  accessToken: string;
  formId: string;
  question: FormQuestionDraft;
  insertIndex: number;
}): Promise<GoogleFormResource> {
  const safeId = encodeURIComponent(params.formId.trim());
  const data = await formsFetch<{ form?: GoogleFormResource }>(
    `https://forms.googleapis.com/v1/forms/${safeId}:batchUpdate`,
    params.accessToken,
    {
      method: 'POST',
      body: JSON.stringify({
        includeFormInResponse: true,
        requests: [buildCreateItemRequest(params.question, params.insertIndex)],
      }),
    }
  );
  if (data.form) return data.form;
  return fetchGoogleForm(params.accessToken, params.formId);
}
