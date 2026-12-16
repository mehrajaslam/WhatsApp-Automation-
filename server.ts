import 'dotenv/config';
import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { GoogleGenAI } from '@google/genai';
import { createServer as createViteServer } from 'vite';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);

function getGeminiClient(): GoogleGenAI {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') {
    throw new Error('GEMINI_API_KEY is not configured in environment secrets.');
  }
  return new GoogleGenAI({
    apiKey,
    httpOptions: { headers: { 'User-Agent': 'aistudio-build' } },
  });
}

function normalizeWhatsappDigits(phone: string): string {
  const digits = phone.replace(/[^\d]/g, '');
  if (digits.startsWith('03') && digits.length === 11) {
    return '92' + digits.slice(1);
  }
  return digits;
}

interface AcademyContextPayload {
  academyName?: string;
  student?: {
    rollNo: string;
    studentName: string;
    parentName: string;
    beltRank: string;
    programName: string;
    monthlyFee: number;
    status: string;
  } | null;
  studentProgram?: {
    name: string;
    days: string;
    timeSlot: string;
    coachName: string;
    matArea: string;
    curriculumFocus: string;
    beltLevels: string;
  } | null;
  latestVoucher?: {
    voucherNo: string;
    billingMonth: string;
    amount: number;
    dueDate: string;
    status: string;
    paymentMethod?: string;
  } | null;
  recentAttendance?: Array<{
    date: string;
    status: string;
  }>;
  allPrograms?: Array<{
    name: string;
    ageGroup: string;
    beltLevels: string;
    days: string;
    timeSlot: string;
    coachName: string;
    matArea: string;
    curriculumFocus: string;
  }>;
  upcomingBeltTests?: Array<{
    title: string;
    testDate: string;
    testTime: string;
    venue: string;
    examinerName: string;
    eligibleBelts: string[];
    gradingFee: number;
    requirementsSummary: string;
    status: string;
  }>;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Health & integration status
  app.get('/api/health', (_req, res) => {
    const whatsappCloudConfigured = Boolean(
      process.env.WHATSAPP_TOKEN && process.env.WHATSAPP_PHONE_NUMBER_ID
    );
    res.json({
      ok: true,
      whatsappCloudConfigured,
    });
  });

  // Gemini-powered WhatsApp auto-reply generator for parents and athletes
  app.post('/api/whatsapp/auto-reply', async (req, res) => {
    try {
      const {
        incomingMessage,
        senderName,
        senderPhone,
        languagePreference = 'auto',
        academyContext = {},
      } = req.body as {
        incomingMessage?: string;
        senderName?: string;
        senderPhone?: string;
        languagePreference?: string;
        academyContext?: AcademyContextPayload;
      };

      if (!incomingMessage || typeof incomingMessage !== 'string' || !incomingMessage.trim()) {
        return res.status(400).json({ error: 'Incoming message text is required.' });
      }

      const ai = getGeminiClient();

      const systemInstruction = `You are the official WhatsApp Desk Assistant for "Pak & World Strikers Taekwondo Academy" (Pak & World Strikers TKD Academy).
Your job is to draft polite, respectful, crisp, and accurate WhatsApp replies to parents and Taekwondo athletes regarding:
- Training timings and batch days
- Training programs, curriculum focus, belt grading test dates, eligibility, and coach assignments
- Monthly fee voucher status, voucher number, amount in PKR, and due date
- Attendance updates and makeup session guidance

Rules:
1. Ground every fact strictly in the provided Academy Context JSON. Never invent timings, fees, voucher numbers, or belt test dates that are not in the context.
2. If a parent asks about a specific student/voucher that is not matched in the context, politely ask for the student's full name or Roll Number (e.g. PWS-001) so the academy coach can verify immediately.
3. Match the language preference:
   - If "auto": reply in English by default, or in polite Roman Urdu if the incoming message is written in Roman Urdu / Urdu.
   - If "roman_urdu": reply in warm, clear Roman Urdu mixed with standard English academy terms (like Fee Voucher, Belt, Sparring).
   - If "english": reply in crisp, respectful English.
4. Keep WhatsApp formatting clean: short paragraphs, simple line breaks, no excessive markdown headers. Sign off concisely as "Pak & World Strikers TKD Academy".`;

      const prompt = `Sender Name: ${senderName || 'Parent / Athlete'}
Sender WhatsApp: ${senderPhone || 'Not provided'}
Language Preference: ${languagePreference}

Academy Context JSON:
${JSON.stringify(academyContext, null, 2)}

Incoming WhatsApp Message:
"${incomingMessage.trim()}"`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: prompt,
        system_instruction: systemInstruction,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              replyText: {
                type: 'string',
                description: 'The ready-to-send WhatsApp reply message for the parent or athlete.',
              },
              detectedIntent: {
                type: 'string',
                enum: ['training_time', 'training_program', 'fee_voucher', 'attendance', 'admission', 'general'],
                description: 'Primary intent of the incoming message.',
              },
              languageUsed: {
                type: 'string',
                description: 'Language used in the reply (e.g. English, Roman Urdu).',
              },
              coachNote: {
                type: 'string',
                description: 'Short internal note for the coach on any follow-up needed.',
              },
            },
            required: ['replyText', 'detectedIntent', 'languageUsed', 'coachNote'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        return res.status(502).json({ error: 'Gemini returned an empty reply.' });
      }

      const parsed = JSON.parse(raw);
      return res.json(parsed);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to generate WhatsApp reply.';
      console.error('Auto-reply error:', error);
      return res.status(500).json({ error: message });
    }
  });

  // Gemini-powered custom WhatsApp reminder template drafter
  app.post('/api/whatsapp/draft-reminder', async (req, res) => {
    try {
      const { category, goal, language = 'English' } = req.body as {
        category?: string;
        goal?: string;
        language?: string;
      };

      if (!goal || typeof goal !== 'string' || !goal.trim()) {
        return res.status(400).json({ error: 'Reminder goal description is required.' });
      }

      const ai = getGeminiClient();

      const systemInstruction = `You write concise, high-clarity WhatsApp reminder templates for Pak & World Strikers Taekwondo Academy.
Available dynamic placeholders you may embed where relevant:
{{parentName}}, {{studentName}}, {{rollNo}}, {{belt}}, {{batch}}, {{trainingDays}}, {{trainingTime}}, {{programFocus}}, {{voucherNo}}, {{amount}}, {{dueDate}}, {{attendanceDate}}, {{status}}.

Return a JSON object with title, triggerTiming, and templateText. Keep WhatsApp messages warm, authoritative, and concise (under 650 characters).`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Category: ${category || 'custom'}\nLanguage: ${language}\nCoach Goal: ${goal.trim()}`,
        system_instruction: systemInstruction,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              title: { type: 'string' },
              triggerTiming: { type: 'string' },
              templateText: { type: 'string' },
            },
            required: ['title', 'triggerTiming', 'templateText'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        return res.status(502).json({ error: 'Gemini returned an empty template.' });
      }
      return res.json(JSON.parse(raw));
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to draft reminder template.';
      console.error('Draft-reminder error:', error);
      return res.status(500).json({ error: message });
    }
  });

  // Gemini-powered Academy Director Weekly Insights & Action Plan
  app.post('/api/academy/insights', async (req, res) => {
    try {
      const { snapshot } = req.body as { snapshot?: Record<string, unknown> };
      if (!snapshot || typeof snapshot !== 'object') {
        return res.status(400).json({ error: 'Academy snapshot payload is required.' });
      }

      const ai = getGeminiClient();
      const systemInstruction = `You are the Senior Operations & Coaching Advisor for Pak & World Strikers Taekwondo Academy.
Analyze the live academy metrics snapshot provided and produce a crisp, high-impact executive brief for the Head Coach.
Rules:
1. Every number, student name, or date you mention MUST come strictly from the provided snapshot JSON.
2. Focus on actionable priorities: absentee retention follow-ups, overdue fee recovery, upcoming belt promotion readiness, and training batch balance.
3. Keep each recommendation practical and concise (1-2 sentences).`;

      const interaction = await ai.interactions.create({
        model: 'gemini-4-hydrogen',
        input: `Live Academy Snapshot JSON:\n${JSON.stringify(snapshot, null, 2)}`,
        system_instruction: systemInstruction,
        store: false,
        response_format: {
          type: 'text',
          mime_type: 'application/json',
          schema: {
            type: 'object',
            properties: {
              headline: { type: 'string' },
              healthSummary: { type: 'string' },
              priorities: {
                type: 'array',
                items: {
                  type: 'object',
                  properties: {
                    title: { type: 'string' },
                    detail: { type: 'string' },
                    area: {
                      type: 'string',
                      enum: ['attendance', 'vouchers', 'beltTests', 'programs', 'whatsapp'],
                    },
                    urgency: {
                      type: 'string',
                      enum: ['high', 'medium', 'normal'],
                    },
                  },
                  required: ['title', 'detail', 'area', 'urgency'],
                },
              },
            },
            required: ['headline', 'healthSummary', 'priorities'],
          },
        },
      });

      const raw = interaction.output_text?.trim();
      if (!raw) {
        return res.status(502).json({ error: 'Gemini returned empty academy insights.' });
      }
      return res.json(JSON.parse(raw));
    } catch (error) {
      const message =
        error instanceof Error ? error.message : 'Failed to generate academy insights.';
      console.error('Academy insights error:', error);
      return res.status(500).json({ error: message });
    }
  });

  // Dispatch WhatsApp message via Meta Cloud API (if configured) or return wa.me fallback URL
  app.post('/api/whatsapp/send', async (req, res) => {
    try {
      const { to, message } = req.body as { to?: string; message?: string };
      if (!to || !message) {
        return res.status(400).json({ error: 'Recipient phone and message text are required.' });
      }

      const cleanDigits = normalizeWhatsappDigits(to);
      if (cleanDigits.length < 7) {
        return res.status(400).json({ error: 'Invalid WhatsApp phone number.' });
      }

      const waLink = `https://wa.me/${cleanDigits}?text=${encodeURIComponent(message)}`;
      const token = process.env.WHATSAPP_TOKEN;
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

      if (!token || !phoneNumberId) {
        return res.json({
          deliveredVia: 'whatsapp_link',
          configured: false,
          waLink,
        });
      }

      const graphResp = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${token}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to: cleanDigits,
            type: 'text',
            text: { body: message },
          }),
        }
      );

      const graphData = await graphResp.json();
      if (!graphResp.ok) {
        return res.status(graphResp.status).json({
          error: graphData?.error?.message || 'Meta WhatsApp Cloud API request failed.',
          waLink,
        });
      }

      return res.json({
        deliveredVia: 'cloud_api',
        configured: true,
        messageId: graphData?.messages?.[0]?.id || null,
        waLink,
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Failed to send WhatsApp message.';
      return res.status(500).json({ error: message });
    }
  });

  // Meta WhatsApp Cloud API Webhook verification
  app.get('/api/whatsapp/webhook', (req, res) => {
    const mode = req.query['hub.mode'];
    const token = req.query['hub.verify_token'];
    const challenge = req.query['hub.challenge'];
    const verifyToken = process.env.WHATSAPP_VERIFY_TOKEN;

    if (mode === 'subscribe' && verifyToken && token === verifyToken) {
      return res.status(200).send(challenge);
    }
    return res.sendStatus(403);
  });

  // Meta WhatsApp Cloud API Incoming message webhook
  app.post('/api/whatsapp/webhook', async (req, res) => {
    try {
      const entry = req.body?.entry?.[0];
      const change = entry?.changes?.[0]?.value;
      const messageObj = change?.messages?.[0];
      const contactObj = change?.contacts?.[0];

      if (!messageObj || messageObj.type !== 'text') {
        return res.sendStatus(200);
      }

      const fromPhone = messageObj.from as string;
      const incomingText = messageObj.text?.body as string;
      const senderName = contactObj?.profile?.name || 'Parent / Athlete';

      const token = process.env.WHATSAPP_TOKEN;
      const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;

      if (token && phoneNumberId && process.env.GEMINI_API_KEY) {
        const ai = getGeminiClient();
        const interaction = await ai.interactions.create({
          model: 'gemini-4-hydrogen',
          input: `Parent/Athlete (${senderName}) asked on WhatsApp: "${incomingText}"`,
          system_instruction:
            'You are the automated WhatsApp desk for Pak & World Strikers TKD Academy. Reply politely and concisely in English or Roman Urdu matching the sender, and let them know the coach will confirm student-specific details if needed.',
          store: false,
        });

        const replyText = interaction.output_text?.trim();
        if (replyText) {
          await fetch(
            `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
            {
              method: 'POST',
              headers: {
                Authorization: `Bearer ${token}`,
                'Content-Type': 'application/json',
              },
              body: JSON.stringify({
                messaging_product: 'whatsapp',
                to: fromPhone,
                type: 'text',
                text: { body: replyText },
              }),
            }
          );
        }
      }

      return res.sendStatus(200);
    } catch (error) {
      console.error('Webhook error:', error);
      return res.sendStatus(200);
    }
  });

  // Vite dev middleware or static production files
  if (process.env.NODE_ENV !== 'production') {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  app.listen(PORT, '0.0.0.0', () => {
    console.log(`Pak & World Strikers TKD Academy server listening on port ${PORT}`);
  });
}

startServer();
