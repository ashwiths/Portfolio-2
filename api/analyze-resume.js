import {
  callGeminiStructured,
  readRequestBody,
  sendJson,
  validatePdfBase64,
} from './_lib/gemini.js';

const RESPONSE_SCHEMA = {
  type: 'OBJECT',
  properties: {
    overallScore: {
      type: 'INTEGER',
      description: 'Overall resume readiness & portfolio alignment score from 0 to 100.',
    },
    executiveSummary: {
      type: 'STRING',
      description: 'Concise 2-4 sentence executive recruiter assessment comparing the resume against the portfolio.',
    },
    missingProjectsAndSkills: {
      type: 'OBJECT',
      properties: {
        missingProjects: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              name: { type: 'STRING' },
              category: { type: 'STRING' },
              url: { type: 'STRING' },
              reason: { type: 'STRING' },
              suggestedResumeLine: { type: 'STRING' },
            },
            required: ['name', 'category', 'url', 'reason', 'suggestedResumeLine'],
          },
        },
        missingSkills: {
          type: 'ARRAY',
          items: {
            type: 'OBJECT',
            properties: {
              skill: { type: 'STRING' },
              sourceCategory: { type: 'STRING' },
              priority: { type: 'STRING', enum: ['High', 'Medium', 'Low'] },
            },
            required: ['skill', 'sourceCategory', 'priority'],
          },
        },
      },
      required: ['missingProjects', 'missingSkills'],
    },
    sectionRewrites: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          section: { type: 'STRING' },
          before: { type: 'STRING' },
          after: { type: 'STRING' },
          impactRationale: { type: 'STRING' },
        },
        required: ['section', 'before', 'after', 'impactRationale'],
      },
    },
    atsAndFormattingGaps: {
      type: 'ARRAY',
      items: {
        type: 'OBJECT',
        properties: {
          issue: { type: 'STRING' },
          severity: { type: 'STRING', enum: ['Critical', 'Moderate', 'Minor'] },
          recommendation: { type: 'STRING' },
        },
        required: ['issue', 'severity', 'recommendation'],
      },
    },
    markdownReport: {
      type: 'STRING',
      description:
        'Clean Markdown report summarizing Missing Projects & Skills, Section-by-Section Before/After Rewrites, and ATS & Formatting Gaps.',
    },
  },
  required: [
    'overallScore',
    'executiveSummary',
    'missingProjectsAndSkills',
    'sectionRewrites',
    'atsAndFormattingGaps',
    'markdownReport',
  ],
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

  const pdfCheck = validatePdfBase64(body.resumeBase64);
  if (pdfCheck.error) {
    sendJson(res, pdfCheck.statusCode, { error: pdfCheck.error });
    return;
  }

  const resumeFileName = String(body.resumeFileName || 'resume.pdf').slice(0, 120);
  const portfolioContext = body.portfolioContext || {};

  const systemInstruction = [
    'You are an expert Staff Technical Recruiter, Engineering Hiring Manager, and ATS Resume Strategist.',
    'Compare the attached candidate PDF resume directly against the candidate portfolio data provided in JSON.',
    'Requirements:',
    '1. Ground every observation strictly in the attached PDF resume and provided portfolio JSON. Do not invent employers, degrees, dates, or fake statistics.',
    '2. Under Missing Projects & Skills: identify high-value shipped projects (such as Tauri/Rust desktop tools, Next.js platforms, React Native apps, extensions, or security/AI projects) and technical skills present on the portfolio that are missing or underrepresented on the resume.',
    '3. Under Section-by-Section Changes: quote exact existing lines/phrases from the PDF in "before" and provide high-impact, action-verb-driven rewrites in "after". Use bracketed placeholders like [X%] or [N+] only when suggesting where the candidate should insert real metrics.',
    '4. Under ATS & Formatting Gaps: evaluate parsing friendliness, keyword alignment, section ordering, link completeness, and visual/layout issues observed in the PDF.',
    '5. Also produce a well-structured markdownReport summarizing all findings.',
  ].join('\n');

  const userPrompt = [
    `Analyze the attached resume (${resumeFileName}) against this live portfolio data:`,
    JSON.stringify(portfolioContext, null, 2),
  ].join('\n\n');

  try {
    const { data: analysis, model, usageMetadata, serviceTier } = await callGeminiStructured({
      apiKey,
      systemInstruction,
      parts: [
        { inlineData: { mimeType: 'application/pdf', data: pdfCheck.base64 } },
        { text: userPrompt },
      ],
      responseSchema: RESPONSE_SCHEMA,
      temperature: 0.25,
    });

    sendJson(res, 200, {
      analysis,
      model,
      usage: usageMetadata ? { ...usageMetadata, serviceTier } : { serviceTier },
      resumeFileName,
      analyzedAt: new Date().toISOString(),
    });
  } catch (error) {
    sendJson(res, error.statusCode || 502, {
      error: error?.message || 'Failed to analyze resume with Gemini API.',
    });
  }
}
