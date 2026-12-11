const DB_NAME = 'portfolio_resume_vault_v1';
const DB_VERSION = 1;
const HISTORY_STORE = 'history';
const META_STORE = 'meta';
const ACTIVE_META_KEY = 'active_portfolio_resume';
const VERSION_STORAGE_KEY = 'portfolio_resume_version';
const MAX_HISTORY_ENTRIES = 25;

export const PORTFOLIO_RESUME_UPDATED_EVENT = 'portfolio-resume-updated';

export function base64ToBlob(base64, mimeType = 'application/pdf') {
  const cleaned = String(base64 || '')
    .trim()
    .replace(/^data:application\/pdf;base64,/i, '');
  const binary = atob(cleaned);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new Blob([bytes], { type: mimeType });
}

export function buildPdfFingerprint(base64, sizeBytes) {
  const clean = String(base64 || '');
  return `${Number(sizeBytes) || clean.length}:${clean.slice(0, 64)}:${clean.slice(-64)}`;
}

function openVaultDb() {
  if (typeof indexedDB === 'undefined') {
    return Promise.resolve(null);
  }
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(HISTORY_STORE)) {
        db.createObjectStore(HISTORY_STORE, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(META_STORE)) {
        db.createObjectStore(META_STORE, { keyPath: 'key' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

function runTx(storeName, mode, operation) {
  return openVaultDb().then((db) => {
    if (!db) return null;
    return new Promise((resolve, reject) => {
      const tx = db.transaction(storeName, mode);
      const store = tx.objectStore(storeName);
      const result = operation(store);
      tx.oncomplete = () => {
        db.close();
        resolve(result?.result ?? null);
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  });
}

export async function listResumeHistory() {
  try {
    const items = await runTx(HISTORY_STORE, 'readonly', (store) => store.getAll());
    if (!Array.isArray(items)) return [];
    return items.sort(
      (a, b) => new Date(b.createdAt || 0).getTime() - new Date(a.createdAt || 0).getTime(),
    );
  } catch {
    return [];
  }
}

export async function addResumeHistoryEntry({
  fileName,
  source,
  sizeBytes,
  pageCount = null,
  fillPct = null,
  prompt = null,
  appliedToPortfolio = false,
  base64,
  resumeData = null,
  layout = null,
  skipIfSameFingerprint = false,
}) {
  if (!base64) return listResumeHistory();

  const existing = await listResumeHistory();
  const fingerprint = buildPdfFingerprint(base64, sizeBytes);

  if (skipIfSameFingerprint) {
    const matched = existing.find((item) => item.fingerprint === fingerprint && item.source === source);
    if (matched) {
      return existing;
    }
  }

  const entry = {
    id: `hist-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
    fingerprint,
    fileName: fileName || 'resume.pdf',
    source: source || 'upload',
    sizeBytes: Number(sizeBytes) || Math.floor((base64.length * 3) / 4),
    pageCount,
    fillPct,
    prompt,
    appliedToPortfolio,
    createdAt: new Date().toISOString(),
    base64,
    resumeData,
    layout,
  };

  try {
    await runTx(HISTORY_STORE, 'readwrite', (store) => store.put(entry));
    const all = await listResumeHistory();
    if (all.length > MAX_HISTORY_ENTRIES) {
      const toRemove = all.slice(MAX_HISTORY_ENTRIES);
      await runTx(HISTORY_STORE, 'readwrite', (store) => {
        for (const stale of toRemove) {
          store.delete(stale.id);
        }
        return null;
      });
    }
  } catch {
    // IndexedDB unavailable
  }

  return listResumeHistory();
}

export async function markHistoryApplied(fingerprint, fileName) {
  try {
    const all = await listResumeHistory();
    const match = all.find((item) => item.fingerprint === fingerprint);
    await runTx(HISTORY_STORE, 'readwrite', (store) => {
      for (const item of all) {
        if (item.appliedToPortfolio && item.fingerprint !== fingerprint) {
          store.put({ ...item, appliedToPortfolio: false });
        }
      }
      if (match) {
        store.put({
          ...match,
          appliedToPortfolio: true,
          fileName: fileName || match.fileName,
          appliedAt: new Date().toISOString(),
        });
      }
      return null;
    });
  } catch {
    // Ignore storage error
  }
  return listResumeHistory();
}

export async function deleteResumeHistoryEntry(id) {
  try {
    await runTx(HISTORY_STORE, 'readwrite', (store) => store.delete(id));
  } catch {
    // Ignore storage error
  }
  return listResumeHistory();
}

export async function clearResumeHistory() {
  try {
    await runTx(HISTORY_STORE, 'readwrite', (store) => store.clear());
  } catch {
    // Ignore storage error
  }
  return [];
}

export async function setActivePortfolioResume({ mode, fileName, sizeBytes, base64, appliedAt }) {
  const version = Date.now();
  try {
    localStorage.setItem(VERSION_STORAGE_KEY, String(version));
  } catch {
    // localStorage unavailable
  }

  try {
    await runTx(META_STORE, 'readwrite', (store) =>
      store.put({
        key: ACTIVE_META_KEY,
        mode: mode || 'local-file',
        version,
        fileName: fileName || 'INFANT ASHIL A UPDATED RESUME.pdf',
        sizeBytes: sizeBytes || null,
        base64: mode === 'browser-override' ? base64 : null,
        appliedAt: appliedAt || new Date().toISOString(),
      }),
    );
  } catch {
    // IndexedDB unavailable
  }

  if (typeof window !== 'undefined') {
    window.dispatchEvent(
      new CustomEvent(PORTFOLIO_RESUME_UPDATED_EVENT, {
        detail: { version, mode, fileName },
      }),
    );
  }

  return version;
}

export function getPortfolioResumeVersion() {
  try {
    return localStorage.getItem(VERSION_STORAGE_KEY) || '';
  } catch {
    return '';
  }
}

export async function resolvePortfolioResumeSource(defaultDownloadName = 'INFANT ASHIL A UPDATED RESUME.pdf') {
  let meta;
  try {
    meta = await runTx(META_STORE, 'readonly', (store) => store.get(ACTIVE_META_KEY));
  } catch {
    meta = null;
  }

  if (meta?.mode === 'browser-override' && meta.base64) {
    const objectUrl = URL.createObjectURL(base64ToBlob(meta.base64));
    return {
      href: objectUrl,
      iframeSrc: `${objectUrl}#toolbar=1`,
      downloadName: meta.fileName || defaultDownloadName,
      objectUrl,
      version: meta.version || '',
      mode: 'browser-override',
    };
  }

  const version = meta?.version || getPortfolioResumeVersion();
  const baseHref = version ? `/resume.pdf?v=${version}` : '/resume.pdf';
  return {
    href: baseHref,
    iframeSrc: `${baseHref}#toolbar=1`,
    downloadName: meta?.fileName || defaultDownloadName,
    objectUrl: null,
    version,
    mode: meta?.mode || 'public-file',
  };
}
