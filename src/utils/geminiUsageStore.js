const USAGE_STORAGE_KEY = 'portfolio_gemini_usage_v1';

function todayKey() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function readGeminiUsageStats() {
  const today = todayKey();
  const fallback = {
    date: today,
    requestsToday: 0,
    tokensToday: 0,
    lastRequestTokens: 0,
    lastPromptTokens: 0,
    lastOutputTokens: 0,
    serviceTier: null,
    lastModel: null,
    lastErrorStatus: null,
    lastErrorMessage: '',
    recentTimestamps: [],
    updatedAt: null,
  };

  try {
    const raw = localStorage.getItem(USAGE_STORAGE_KEY);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    const now = Date.now();
    const recentTimestamps = (Array.isArray(parsed.recentTimestamps) ? parsed.recentTimestamps : []).filter(
      (ts) => typeof ts === 'number' && now - ts < 60000,
    );

    if (parsed.date !== today) {
      return { ...fallback, recentTimestamps };
    }

    return {
      ...fallback,
      ...parsed,
      recentTimestamps,
    };
  } catch {
    return fallback;
  }
}

export function recordGeminiRequestResult({ ok, statusCode = 200, errorMessage = '', model = null, usage = null }) {
  const current = readGeminiUsageStats();
  const now = Date.now();
  const recentTimestamps = [...current.recentTimestamps.filter((ts) => now - ts < 60000), now];

  const promptTokens = Number(usage?.promptTokenCount) || 0;
  const outputTokens = Number(usage?.candidatesTokenCount) || 0;
  const totalTokens = Number(usage?.totalTokenCount) || promptTokens + outputTokens;

  const next = {
    ...current,
    date: todayKey(),
    requestsToday: current.requestsToday + 1,
    tokensToday: current.tokensToday + (ok ? totalTokens : 0),
    lastRequestTokens: ok ? totalTokens : current.lastRequestTokens,
    lastPromptTokens: ok ? promptTokens : current.lastPromptTokens,
    lastOutputTokens: ok ? outputTokens : current.lastOutputTokens,
    serviceTier: usage?.serviceTier || current.serviceTier,
    lastModel: model || current.lastModel,
    lastErrorStatus: ok ? null : statusCode,
    lastErrorMessage: ok ? '' : String(errorMessage || ''),
    recentTimestamps,
    updatedAt: new Date().toISOString(),
  };

  try {
    localStorage.setItem(USAGE_STORAGE_KEY, JSON.stringify(next));
  } catch {
    // localStorage unavailable
  }

  return next;
}

export function countRecentRpm(stats) {
  const now = Date.now();
  return (Array.isArray(stats?.recentTimestamps) ? stats.recentTimestamps : []).filter(
    (ts) => typeof ts === 'number' && now - ts < 60000,
  ).length;
}
