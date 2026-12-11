import {
  callGeminiStructured,
  readRequestBody,
  sendJson,
  validatePdfBase64,
} from './_lib/gemini.js';

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    assistantReply: {
      type: 'STRING',
      description: 'Concise 1-3 sentence reply explaining the exact text and page layout changes applied.',
    },
    layout: {
      type: 'OBJECT',
      properties: {
        pageTarget: {
          type: 'INTEGER',
          description: 'Target page count (1 for single-page condensed resume, 2 for standard two-page layout).',
        },
        fontSizePt: {
          type: 'NUMBER',
          description: 'Body font size in points (e.g., 8.5 to 10.5).',
        },
        lineHeight: {
          type: 'NUMBER',
          description: 'Line spacing multiplier (e.g., 1.15 to 1.35).',
        },
        sectionGapPt: {
          type: 'NUMBER',
          description: 'Vertical spacing between sections in points (e.g., 6 to 12).',
        },
        marginPt: {
          type: 'NUMBER',
          description: 'A4 page margin in points (e.g., 22 to 36).',
        },
      },
      required: ['pageTarget', 'fontSizePt', 'lineHeight', 'sectionGapPt', 'marginPt'],
    },
    resume: {
      type: 'OBJECT',
      properties: {
        name: { type: 'STRING' },
        contactLine: { type: 'STRING' },
        links: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              label: { type: 'STRING' },
              url: { type: 'STRING' },
            },
            required: ['label', 'url'],
          },
        },
        headline: { type: 'STRING' },
        summary: { type: 'STRING' },
        skills: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              category: { type: 'STRING' },
              items: { type: 'STRING' },
            },
            required: ['category', 'items'],
          },
        },
        experience: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              organization: { type: 'STRING' },
              role: { type: 'STRING' },
              period: { type: 'STRING' },
              bullets: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
            },
            required: ['organization', 'role', 'period', 'bullets'],
          },
        },
        projects: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              title: { type: 'STRING' },
              subtitle: { type: 'STRING' },
              tech: { type: 'STRING' },
              bullets: {
                type: 'ARRAY',
                items: { type: 'STRING' },
              },
              url: { type: 'STRING' },
            },
            required: ['title', 'subtitle', 'tech', 'bullets'],
          },
        },
        education: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              institution: { type: 'STRING' },
              degree: { type: 'STRING' },
              period: { type: 'STRING' },
              details: { type: 'STRING' },
            },
            required: ['institution', 'degree', 'period'],
          },
        },
        achievements: {
          type: 'ARRAY',
          items: { type: 'STRING' },
        },
      },
      required: [
        'name',
        'contactLine',
        'links',
        'headline',
        'summary',
        'skills',
        'experience',
        'projects',
        'education',
        'achievements',
      ],
    },
  },
  required: ['assistantReply', 'layout', 'resume'],
};

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'POST') {
    sendJson(res, 405, { error: 'Method not allowed. Use POST.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) {
    sendJson(res, 500, {
      error:
        'Missing GEMINI_API_KEY on the server. Add GEMINI_API_KEY to Vercel Environment Variables (or .env.local for local dev).',
    });
    return;
  }

  let body;
  try {
    body = await readRequestBody(req);
  } catch (error) {
    sendJson(res, error.statusCode || 400, {
      error: error.statusCode === 413 ? error.message : 'Invalid JSON request body.',
    });
    return;
  }

  const instruction = String(body.instruction || '').trim();
  if (!instruction) {
    sendJson(res, 400, { error: 'instruction (chat prompt) is required.' });
    return;
  }

  const currentResume = body.currentResume || null;
  const currentLayout = body.currentLayout || null;
  const currentPdfMetrics = body.currentPdfMetrics || null;
  const chatHistory = Array.isArray(body.chatHistory) ? body.chatHistory.slice(-8) : [];
  const portfolioContext = body.portfolioContext || {};

  let pdfBase64 = null;
  if (body.resumeBase64 || !currentResume) {
    const pdfCheck = validatePdfBase64(body.resumeBase64);
    if (pdfCheck.error) {
      if (!currentResume) {
        sendJson(res, pdfCheck.statusCode, { error: pdfCheck.error });
        return;
      }
    } else {
      pdfBase64 = pdfCheck.base64;
    }
  }

  const systemInstruction = [
    'You are an interactive Resume Architect & Editor inside a dark-themed developer portfolio workspace.',
    'The user sends natural-language instructions (sometimes in English or Tanglish) to customize their resume text, sections, or page count (e.g., merging/condensing content into 1 full A4 page with zero empty trailing space, adding portfolio projects, rewriting bullets, or removing empty space).',
    'Rules:',
    '1. Preserve factual accuracy from the attached PDF resume and provided portfolioContext JSON. Never invent fake employers, degrees, dates, or fabricated numbers.',
    '2. For links on Infant Ashil A\'s resume, use verified portfolio links: LinkedIn (https://www.linkedin.com/in/infant-ashil-a-b88a39361/), GitHub (https://github.com/ashwiths), Portfolio (https://www.ashil.space/). Do not include unrelated template URLs.',
    '3. When targeting 1 page (or removing empty space / condensing pages): set layout.pageTarget = 1 with balanced readable typography (fontSizePt ~9.2-9.8, lineHeight ~1.22-1.28, sectionGapPt ~8-10, marginPt ~26-29) and AIM TO FILL ~90%-96% OF ONE FULL A4 PAGE so there is NO large blank whitespace at the bottom. Never over-delete rich experience or projects: keep a 3-line summary, 5-6 skill rows, all relevant roles (1-2 strong bullets each), 4 top portfolio/resume projects (2 bullets each or 1-2 crisp bullets with real stack & impact), full education details, and 2-3 achievements.',
    '4. NEVER produce a nearly-empty trailing page or sparse bottom half: if content overflows slightly onto a mostly empty page 2, consolidate onto pageTarget = 1; if content currently fills <80% of page 1 (look at currentPdfMetrics if provided), restore/expand factual bullets and add high-signal projects from portfolioContext or the attached original PDF so the page is balanced and complete.',
    '5. When adding projects/skills requested by the user, draw accurate details from portfolioContext.',
    '6. When currentResume is provided, apply the user\'s new instruction incrementally on top of currentResume (and recover detail from the attached original PDF if needed to fill empty space) without dropping sections the user wants to keep.',
  ].join('\n');

  const promptSections = [
    `USER INSTRUCTION: "${instruction}"`,
    currentResume
      ? `CURRENT STRUCTURED RESUME STATE:\n${JSON.stringify(currentResume, null, 2)}`
      : 'Extract the initial resume structure accurately from the attached PDF document before applying the user instruction.',
    currentLayout ? `CURRENT LAYOUT SETTINGS:\n${JSON.stringify(currentLayout, null, 2)}` : null,
    currentPdfMetrics
      ? `CURRENT RENDERED PDF METRICS: ${JSON.stringify(currentPdfMetrics)} (if fillPct < 82 or pageCount > pageTarget, enrich or balance spacing so there is no empty page space).`
      : null,
    chatHistory.length > 0
      ? `RECENT CHAT HISTORY:\n${chatHistory.map((m) => `${m.role.toUpperCase()}: ${m.text}`).join('\n')}`
      : null,
    `PORTFOLIO CONTEXT:\n${JSON.stringify(portfolioContext, null, 2)}`,
  ].filter(Boolean);

  const parts = [];
  if (pdfBase64) {
    parts.push({ inlineData: { mimeType: 'application/pdf', data: pdfBase64 } });
  }
  parts.push({ text: promptSections.join('\n\n') });

  try {
    const { data, model, usageMetadata, serviceTier } = await callGeminiStructured({
      apiKey,
      systemInstruction,
      parts,
      responseSchema: RESPONSE_SCHEMA,
      temperature: 0.2,
    });

    sendJson(res, 200, {
      ...data,
      model,
      usage: usageMetadata ? { ...usageMetadata, serviceTier } : { serviceTier },
      updatedAt: new Date().toISOString(),
    });
  } catch (error) {
    sendJson(res, error.statusCode || 502, {
      error: error?.message || 'Failed to customize resume with Gemini API.',
    });
  }
}
