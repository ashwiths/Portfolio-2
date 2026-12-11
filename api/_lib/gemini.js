export const DEFAULT_GEMINI_MODELS = [
  process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite',
  'gemini-flash-latest',
];

const MAX_PAYLOAD_BYTES = 8 * 1024 * 1024;
const MAX_PDF_BYTES = 4.5 * 1024 * 1024;

function buildGeminiEndpoint(model) {
  return `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`;
}

export function sendJson(res, statusCode, payload) {
  res.statusCode = statusCode;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(payload));
}

export async function readRequestBody(req) {
  if (req.body && typeof req.body === 'object') {
    return req.body;
  }
  if (typeof req.body === 'string') {
    return JSON.parse(req.body);
  }

  const chunks = [];
  let totalBytes = 0;

  for await (const chunk of req) {
    totalBytes += chunk.length;
    if (totalBytes > MAX_PAYLOAD_BYTES) {
      const error = new Error('Request payload exceeds maximum allowed size.');
      error.statusCode = 413;
      throw error;
    }
    chunks.push(chunk);
  }

  const raw = Buffer.concat(chunks).toString('utf8');
  return raw ? JSON.parse(raw) : {};
}

export function stripBase64DataUrl(value) {
  return String(value || '')
    .trim()
    .replace(/^data:application\/pdf;base64,/i, '');
}

export function validatePdfBase64(rawBase64) {
  const cleaned = stripBase64DataUrl(rawBase64);
  if (!cleaned) {
    return { error: 'resumeBase64 (PDF content) is required.', statusCode: 400 };
  }
  const estimatedBytes = Math.floor((cleaned.length * 3) / 4);
  if (estimatedBytes > MAX_PDF_BYTES) {
    return {
      error: 'PDF exceeds the 4.5 MB limit for serverless analysis. Upload a smaller PDF.',
      statusCode: 413,
    };
  }
  return { base64: cleaned };
}

function parseGeminiJson(rawText) {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```json\s*/i, '')
    .replace(/^```\s*/i, '')
    .replace(/\s*```$/i, '')
    .trim();
  return JSON.parse(cleaned);
}

export async function callGeminiStructured({
  apiKey,
  systemInstruction,
  parts,
  responseSchema,
  temperature = 0.25,
}) {
  const modelsToTry = [...new Set(DEFAULT_GEMINI_MODELS.filter(Boolean))];
  let geminiResponse = null;
  let activeModel = modelsToTry[0];
  let lastErrorText = '';

  for (const model of modelsToTry) {
    activeModel = model;
    geminiResponse = await fetch(buildGeminiEndpoint(model), {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        systemInstruction: {
          parts: [{ text: systemInstruction }],
        },
        contents: [
          {
            role: 'user',
            parts,
          },
        ],
        generationConfig: {
          temperature,
          responseMimeType: 'application/json',
          responseSchema,
        },
      }),
    });

    if (geminiResponse.ok) break;
    lastErrorText = await geminiResponse.text().catch(() => '');
    if (geminiResponse.status !== 404) break;
  }

  if (!geminiResponse || !geminiResponse.ok) {
    const status = geminiResponse ? geminiResponse.status : 502;
    let errMessage = `Gemini API error (${status})`;
    try {
      const parsedErr = JSON.parse(lastErrorText);
      if (parsedErr?.error?.message) {
        errMessage = parsedErr.error.message;
      }
    } catch {
      // Keep HTTP status fallback
    }
    const err = new Error(errMessage);
    err.statusCode = status >= 500 ? 502 : status;
    throw err;
  }

  const geminiPayload = await geminiResponse.json();
  const rawCandidateText = geminiPayload?.candidates?.[0]?.content?.parts?.[0]?.text;

  if (!rawCandidateText) {
    const err = new Error('Gemini returned an empty response. Try again.');
    err.statusCode = 502;
    throw err;
  }

  const serviceTier =
    geminiResponse.headers.get('x-gemini-service-tier') ||
    geminiPayload?.usageMetadata?.serviceTier ||
    null;

  return {
    data: parseGeminiJson(rawCandidateText),
    model: activeModel,
    usageMetadata: geminiPayload?.usageMetadata || null,
    serviceTier,
  };
}
