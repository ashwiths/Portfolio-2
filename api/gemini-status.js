import { DEFAULT_GEMINI_MODELS, sendJson } from './_lib/gemini.js';

export default async function handler(req, res) {
  if (req.method === 'OPTIONS') {
    res.statusCode = 204;
    res.end();
    return;
  }

  if (req.method !== 'GET') {
    sendJson(res, 405, { error: 'Method not allowed. Use GET.' });
    return;
  }

  const apiKey = process.env.GEMINI_API_KEY;
  const activeModel = DEFAULT_GEMINI_MODELS[0] || 'gemini-3.5-flash-lite';
  const checkedAt = new Date().toISOString();

  if (!apiKey) {
    sendJson(res, 200, {
      configured: false,
      keyValid: false,
      statusCode: 500,
      model: activeModel,
      displayName: 'Gemini API Key Missing',
      inputTokenLimit: null,
      outputTokenLimit: null,
      error: 'GEMINI_API_KEY is not configured on the server.',
      checkedAt,
    });
    return;
  }

  for (const model of [...new Set(DEFAULT_GEMINI_MODELS.filter(Boolean))]) {
    try {
      const response = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/${model}`,
        {
          method: 'GET',
          headers: { 'x-goog-api-key': apiKey },
        },
      );

      if (response.ok) {
        const meta = await response.json();
        sendJson(res, 200, {
          configured: true,
          keyValid: true,
          statusCode: response.status,
          model,
          displayName: meta?.displayName || model,
          version: meta?.version || null,
          inputTokenLimit: meta?.inputTokenLimit || null,
          outputTokenLimit: meta?.outputTokenLimit || null,
          checkedAt,
        });
        return;
      }

      if (response.status === 404) {
        continue;
      }

      const rawErr = await response.text().catch(() => '');
      let message = `Gemini API status ${response.status}`;
      try {
        const parsed = JSON.parse(rawErr);
        if (parsed?.error?.message) message = parsed.error.message;
      } catch {
        // Keep status message
      }

      sendJson(res, 200, {
        configured: true,
        keyValid: false,
        statusCode: response.status,
        model,
        displayName: model,
        inputTokenLimit: null,
        outputTokenLimit: null,
        error: message,
        checkedAt,
      });
      return;
    } catch (error) {
      sendJson(res, 200, {
        configured: true,
        keyValid: false,
        statusCode: 502,
        model,
        displayName: model,
        inputTokenLimit: null,
        outputTokenLimit: null,
        error: error?.message || 'Network error while reaching Gemini API.',
        checkedAt,
      });
      return;
    }
  }

  sendJson(res, 200, {
    configured: true,
    keyValid: false,
    statusCode: 404,
    model: activeModel,
    displayName: activeModel,
    inputTokenLimit: null,
    outputTokenLimit: null,
    error: 'Configured Gemini model was not found for this API key.',
    checkedAt,
  });
}
