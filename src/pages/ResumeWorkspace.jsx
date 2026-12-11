import { useState, useEffect, useMemo, useRef } from 'react';
import {
  ShieldCheck,
  UploadCloud,
  Sparkles,
  FileText,
  AlertTriangle,
  CheckCircle2,
  Loader2,
  Copy,
  Check,
  Eye,
  EyeOff,
  RotateCcw,
  ArrowLeft,
  ArrowRight,
  ExternalLink,
  Layers,
  Wrench,
  SearchCheck,
  Save,
  Link2,
  X,
  Download,
  MessageSquare,
  Send,
  SlidersHorizontal,
  History,
  Lock,
  Globe,
  Trash2,
  Activity,
  Cpu,
  RefreshCw,
} from 'lucide-react';
import featuredProjects from '../data/featuredProjects.json';
import bentoCategories from '../data/bentoCategories.json';
import experienceData from '../data/experience.json';
import { buildResumePdf } from '../utils/resumePdfBuilder';
import {
  addResumeHistoryEntry,
  base64ToBlob,
  buildPdfFingerprint,
  clearResumeHistory,
  deleteResumeHistoryEntry,
  listResumeHistory,
  markHistoryApplied,
  resolvePortfolioResumeSource,
  setActivePortfolioResume,
} from '../utils/resumeHistoryStore';
import {
  countRecentRpm,
  readGeminiUsageStats,
  recordGeminiRequestResult,
} from '../utils/geminiUsageStore';

const CHAT_PRESETS = [
  'Merge content and fit everything into 1 page',
  'Fill page evenly & remove empty space',
  'Add Taskapp, Custon & USB Guard and keep it 1 page',
  'Tighten Professional Summary and strengthen action verbs',
  'Expand layout cleanly to 2 balanced pages',
];

const PORTFOLIO_RESUME_URL = '/resume.pdf';
const PORTFOLIO_RESUME_NAME = 'INFANT ASHIL A UPDATED RESUME.pdf';
const LEGACY_CANVA_LANDING_URL = 'https://www.canva.com/create/resumes/';
const DEFAULT_CANVA_URL =
  import.meta.env.VITE_CANVA_RESUME_URL || 'https://www.canva.com/design/DAHVXCxahDk/edit';
const CANVA_PROJECTS_URL = 'https://www.canva.com/projects';
const CANVA_STORAGE_KEY = 'portfolio_canva_resume_url';

function extractCanvaDesignInfo(buffer) {
  try {
    const raw = new TextDecoder('latin1').decode(buffer);
    const keywordsMatch = raw.match(/\/Keywords\s*\(([^)]*)\)/);
    if (!keywordsMatch) return null;
    const idMatch = keywordsMatch[1].match(/\b(DA[A-Za-z0-9_-]{8,14})\b/);
    if (!idMatch) return null;
    return {
      designId: idMatch[1],
      editUrl: `https://www.canva.com/design/${idMatch[1]}/edit`,
    };
  } catch {
    return null;
  }
}

function getInitialCanvaUrl() {
  try {
    const saved = localStorage.getItem(CANVA_STORAGE_KEY);
    if (!saved || saved === LEGACY_CANVA_LANDING_URL) {
      if (saved === LEGACY_CANVA_LANDING_URL) {
        localStorage.removeItem(CANVA_STORAGE_KEY);
      }
      return DEFAULT_CANVA_URL;
    }
    return saved;
  } catch {
    return DEFAULT_CANVA_URL;
  }
}

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...slice);
  }
  return btoa(binary);
}

function formatBytes(bytes) {
  if (!bytes) return '0 KB';
  if (bytes < 1024 * 1024) {
    return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  }
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function priorityClasses(priority) {
  if (priority === 'High') {
    return 'border-[#D4AF37]/60 bg-[#D4AF37]/15 text-[#F7E7C4]';
  }
  if (priority === 'Medium') {
    return 'border-[#8C6D4F]/60 bg-[#8C6D4F]/15 text-[#E8D7C5]';
  }
  return 'border-zinc-700/70 bg-zinc-900/80 text-zinc-300';
}

function severityClasses(severity) {
  if (severity === 'Critical') {
    return 'border-red-500/40 bg-red-500/10 text-red-300';
  }
  if (severity === 'Moderate') {
    return 'border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F7E7C4]';
  }
  return 'border-[#8C6D4F]/40 bg-[#17130F] text-[#C4B5A5]';
}

export default function ResumeWorkspace() {
  const fileInputRef = useRef(null);

  const [resumeState, setResumeState] = useState({
    status: 'loading', // 'loading' | 'ready' | 'error'
    source: 'portfolio', // 'portfolio' | 'upload'
    fileName: PORTFOLIO_RESUME_NAME,
    sizeBytes: 0,
    base64: '',
    previewUrl: PORTFOLIO_RESUME_URL,
    customObjectUrl: null,
    error: '',
  });

  const [reloadToken, setReloadToken] = useState(0);
  const [showPdfPreview, setShowPdfPreview] = useState(true);
  const [splitHighlightView, setSplitHighlightView] = useState(true);
  const [pdfFitMode, setPdfFitMode] = useState('Fit');
  const [showContextPreview, setShowContextPreview] = useState(false);

  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysisError, setAnalysisError] = useState('');
  const [analysisResult, setAnalysisResult] = useState(null);
  const [analysisMeta, setAnalysisMeta] = useState(null);
  const [copiedKey, setCopiedKey] = useState('');

  const [canvaUrl, setCanvaUrl] = useState(getInitialCanvaUrl);
  const [canvaDraftUrl, setCanvaDraftUrl] = useState(getInitialCanvaUrl);
  const [detectedCanvaId, setDetectedCanvaId] = useState('');
  const [canvaUrlStatus, setCanvaUrlStatus] = useState('');
  const [toastMessage, setToastMessage] = useState('');
  const toastTimerRef = useRef(null);

  const [editedPdf, setEditedPdf] = useState(null);
  const [viewingVersion, setViewingVersion] = useState('edited'); // 'edited' | 'original'
  const [chatMessages, setChatMessages] = useState([]);
  const [chatInput, setChatInput] = useState('');
  const [isCustomizing, setIsCustomizing] = useState(false);
  const [chatError, setChatError] = useState('');
  const chatScrollRef = useRef(null);

  const [historyEntries, setHistoryEntries] = useState([]);
  const [showHistoryModal, setShowHistoryModal] = useState(false);

  const [applyModalOpen, setApplyModalOpen] = useState(false);
  const [applyTarget, setApplyTarget] = useState(null);
  const [applyPasscode, setApplyPasscode] = useState('');
  const [showPasscodeText, setShowPasscodeText] = useState(false);
  const [isApplyingToPortfolio, setIsApplyingToPortfolio] = useState(false);
  const [applyError, setApplyError] = useState('');

  const [geminiStatus, setGeminiStatus] = useState({
    loading: true,
    configured: true,
    keyValid: null,
    statusCode: null,
    model: 'gemini-3.5-flash-lite',
    displayName: 'Gemini 3.5 Flash Lite',
    inputTokenLimit: 1048576,
    outputTokenLimit: 65536,
    error: '',
    checkedAt: null,
  });
  const [geminiUsage, setGeminiUsage] = useState(() => {
    const initial = readGeminiUsageStats();
    return { ...initial, rpmCount: countRecentRpm(initial) };
  });

  // Extract live portfolio project, tech category, and experience data
  const portfolioContext = useMemo(() => {
    const skillCategories = bentoCategories.map((category) => {
      const projects = [];
      const techStack = [];
      for (const item of category.items || []) {
        if (typeof item === 'object' && item !== null) {
          projects.push({ name: item.name, url: item.url });
        } else if (typeof item === 'string') {
          techStack.push(item);
        }
      }
      return {
        title: category.title,
        badge: category.badge,
        description: category.description,
        projects,
        techStack,
      };
    });

    const totalCategorizedProjects = skillCategories.reduce(
      (sum, cat) => sum + cat.projects.length,
      0
    );

    return {
      summaryCounts: {
        featuredCount: featuredProjects.length,
        categoryCount: skillCategories.length,
        totalCategorizedProjects,
        experienceCount: experienceData.length,
      },
      payload: {
        candidate: {
          name: 'Infant Ashil A',
          role: 'Full Stack Developer & Software Engineer',
        },
        featuredProjects: featuredProjects.map((project) => ({
          title: project.title,
          category: project.category,
          description: project.description,
          tech: project.tech,
          metrics: project.metrics,
          liveUrl: project.demoUrl || null,
          githubUrl: project.githubUrl || null,
        })),
        skillCategories,
        experience: experienceData.map((item) => ({
          year: item.year,
          title: item.title,
          organization: item.organization,
          description: item.description,
        })),
      },
    };
  }, []);

  // Auto-fetch existing portfolio resume PDF on mount or reset
  useEffect(() => {
    let cancelled = false;

    async function loadPortfolioResume() {
      try {
        const resolved = await resolvePortfolioResumeSource(PORTFOLIO_RESUME_NAME);
        const res = await fetch(resolved.href);
        if (!res.ok) {
          throw new Error(`Unable to load portfolio resume (${res.status}).`);
        }
        const buffer = await res.arrayBuffer();
        const base64 = arrayBufferToBase64(buffer);
        const canvaInfo = extractCanvaDesignInfo(buffer);
        if (cancelled) {
          if (resolved.objectUrl) URL.revokeObjectURL(resolved.objectUrl);
          return;
        }

        if (canvaInfo) {
          setDetectedCanvaId(canvaInfo.designId);
          const hasCustomSaved = (() => {
            try {
              const saved = localStorage.getItem(CANVA_STORAGE_KEY);
              return Boolean(saved && saved !== LEGACY_CANVA_LANDING_URL);
            } catch {
              return false;
            }
          })();
          if (!hasCustomSaved) {
            setCanvaUrl(canvaInfo.editUrl);
            setCanvaDraftUrl(canvaInfo.editUrl);
          }
        }

        const updatedHistory = await addResumeHistoryEntry({
          fileName: resolved.downloadName || PORTFOLIO_RESUME_NAME,
          source: 'portfolio-baseline',
          sizeBytes: buffer.byteLength,
          appliedToPortfolio: true,
          base64,
          skipIfSameFingerprint: true,
        });
        if (!cancelled) {
          setHistoryEntries(updatedHistory);
          setResumeState({
            status: 'ready',
            source: 'portfolio',
            fileName: resolved.downloadName || PORTFOLIO_RESUME_NAME,
            sizeBytes: buffer.byteLength,
            base64,
            previewUrl: resolved.href,
            customObjectUrl: resolved.objectUrl,
            error: '',
          });
        }
      } catch (err) {
        if (cancelled) return;
        setResumeState((prev) => ({
          ...prev,
          status: 'error',
          error: err?.message || 'Failed to fetch /resume.pdf from portfolio.',
        }));
      }
    }

    loadPortfolioResume();

    return () => {
      cancelled = true;
    };
  }, [reloadToken]);

  const fetchGeminiStatus = async () => {
    try {
      const response = await fetch('/api/gemini-status');
      const data = await response.json().catch(() => ({}));
      if (response.ok && data) {
        setGeminiStatus({
          loading: false,
          configured: Boolean(data.configured),
          keyValid: Boolean(data.keyValid),
          statusCode: data.statusCode || null,
          model: data.model || 'gemini-3.5-flash-lite',
          displayName: data.displayName || data.model || 'Gemini 3.5 Flash Lite',
          inputTokenLimit: data.inputTokenLimit || null,
          outputTokenLimit: data.outputTokenLimit || null,
          error: data.error || '',
          checkedAt: data.checkedAt || null,
        });
      }
    } catch {
      setGeminiStatus((prev) => ({
        ...prev,
        loading: false,
        keyValid: false,
        error: 'Unable to check Gemini API status.',
      }));
    }
  };

  useEffect(() => {
    let active = true;
    async function initWorkspaceMeta() {
      const storedHistory = await listResumeHistory();
      if (active) setHistoryEntries(storedHistory);
      try {
        const res = await fetch('/api/gemini-status');
        const data = await res.json().catch(() => ({}));
        if (active && res.ok && data) {
          setGeminiStatus({
            loading: false,
            configured: Boolean(data.configured),
            keyValid: Boolean(data.keyValid),
            statusCode: data.statusCode || null,
            model: data.model || 'gemini-3.5-flash-lite',
            displayName: data.displayName || data.model || 'Gemini 3.5 Flash Lite',
            inputTokenLimit: data.inputTokenLimit || null,
            outputTokenLimit: data.outputTokenLimit || null,
            error: data.error || '',
            checkedAt: data.checkedAt || null,
          });
        }
      } catch {
        if (active) {
          setGeminiStatus((prev) => ({ ...prev, loading: false }));
        }
      }
    }
    initWorkspaceMeta();
    return () => {
      active = false;
    };
  }, []);

  // Revoke temporary blob object URLs on replacement/unmount
  useEffect(() => {
    const objectUrl = resumeState.customObjectUrl;
    return () => {
      if (objectUrl) {
        URL.revokeObjectURL(objectUrl);
      }
    };
  }, [resumeState.customObjectUrl]);

  useEffect(() => {
    const editedUrl = editedPdf?.url;
    return () => {
      if (editedUrl) {
        URL.revokeObjectURL(editedUrl);
      }
    };
  }, [editedPdf?.url]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages, isCustomizing]);

  const handleFileUpload = async (event) => {
    const file = event.target.files?.[0];
    if (!file) return;

    if (file.type !== 'application/pdf' && !file.name.toLowerCase().endsWith('.pdf')) {
      setAnalysisError('Please select a valid PDF file (.pdf).');
      return;
    }

    if (file.size > 4.5 * 1024 * 1024) {
      setAnalysisError('Uploaded PDF exceeds 4.5 MB limit. Please upload a smaller PDF.');
      return;
    }

    try {
      setAnalysisError('');
      const buffer = await file.arrayBuffer();
      const base64 = arrayBufferToBase64(buffer);
      const objectUrl = URL.createObjectURL(file);
      const canvaInfo = extractCanvaDesignInfo(buffer);

      if (canvaInfo) {
        setDetectedCanvaId(canvaInfo.designId);
        setCanvaUrl(canvaInfo.editUrl);
        setCanvaDraftUrl(canvaInfo.editUrl);
      } else {
        setDetectedCanvaId('');
      }

      setResumeState({
        status: 'ready',
        source: 'upload',
        fileName: file.name,
        sizeBytes: file.size,
        base64,
        previewUrl: objectUrl,
        customObjectUrl: objectUrl,
        error: '',
      });
      setAnalysisResult(null);
      setAnalysisMeta(null);
      setEditedPdf(null);
      setChatMessages([]);
      setChatError('');

      const nextHistory = await addResumeHistoryEntry({
        fileName: file.name,
        source: 'upload',
        sizeBytes: file.size,
        base64,
      });
      setHistoryEntries(nextHistory);
      showToast(`Uploaded "${file.name}" and saved to PDF history.`);
    } catch {
      setAnalysisError('Could not read the selected PDF file.');
    } finally {
      event.target.value = '';
    }
  };

  const handleResetToPortfolioPdf = () => {
    setAnalysisError('');
    setAnalysisResult(null);
    setAnalysisMeta(null);
    setEditedPdf(null);
    setChatMessages([]);
    setChatError('');
    setResumeState((prev) => ({
      ...prev,
      status: 'loading',
      error: '',
    }));
    setReloadToken((n) => n + 1);
  };

  const activeResumeBase64 =
    editedPdf && viewingVersion === 'edited' ? editedPdf.base64 : resumeState.base64;
  const activePreviewUrl =
    editedPdf && viewingVersion === 'edited' ? editedPdf.url : resumeState.previewUrl;
  const activeFileName =
    editedPdf && viewingVersion === 'edited' ? editedPdf.fileName : resumeState.fileName;
  const activeSizeBytes =
    editedPdf && viewingVersion === 'edited' ? editedPdf.sizeBytes : resumeState.sizeBytes;

  const handleAnalyze = async () => {
    if (resumeState.status !== 'ready' || !activeResumeBase64) {
      setAnalysisError('Wait for the resume PDF to finish loading or upload a PDF first.');
      return;
    }

    setIsAnalyzing(true);
    setAnalysisError('');

    try {
      const response = await fetch('/api/analyze-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          resumeBase64: activeResumeBase64,
          resumeFileName: activeFileName,
          portfolioContext: portfolioContext.payload,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const failedStats = recordGeminiRequestResult({
          ok: false,
          statusCode: response.status,
          errorMessage: data?.error || `Analysis request failed (${response.status}).`,
        });
        setGeminiUsage({ ...failedStats, rpmCount: countRecentRpm(failedStats) });
        if (response.status === 429) {
          setGeminiStatus((prev) => ({
            ...prev,
            keyValid: false,
            statusCode: 429,
            error: data?.error || 'Rate limit reached (429).',
          }));
        }
        throw new Error(data?.error || `Analysis request failed (${response.status}).`);
      }

      const okStats = recordGeminiRequestResult({
        ok: true,
        statusCode: 200,
        model: data.model,
        usage: data.usage,
      });
      setGeminiUsage({ ...okStats, rpmCount: countRecentRpm(okStats) });
      setGeminiStatus((prev) => ({
        ...prev,
        loading: false,
        keyValid: true,
        statusCode: 200,
        model: data.model || prev.model,
        error: '',
      }));

      setAnalysisResult(data.analysis);
      setAnalysisMeta({
        model: data.model || 'gemini-3.5-flash-lite',
        analyzedAt: data.analyzedAt,
        resumeFileName: data.resumeFileName || activeFileName,
      });
    } catch (error) {
      setAnalysisError(error?.message || 'Unable to complete AI resume analysis.');
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleSendChatInstruction = async (overridePrompt) => {
    const promptText = String(overridePrompt ?? chatInput).trim();
    if (!promptText || isCustomizing) return;

    if (resumeState.status !== 'ready' || !resumeState.base64) {
      setChatError('Wait for the resume PDF to finish loading first.');
      return;
    }

    setIsCustomizing(true);
    setChatError('');
    if (overridePrompt === undefined) {
      setChatInput('');
    }

    const userMsg = { id: `u-${Date.now()}`, role: 'user', text: promptText };
    const nextHistory = [...chatMessages, userMsg];
    setChatMessages(nextHistory);

    try {
      const response = await fetch('/api/customize-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          instruction: promptText,
          resumeBase64: resumeState.base64,
          currentResume: editedPdf?.resumeData || null,
          currentLayout: editedPdf?.layout || null,
          currentPdfMetrics: editedPdf
            ? { pageCount: editedPdf.pageCount, fillPct: editedPdf.fillPct }
            : null,
          chatHistory: nextHistory.map((m) => ({ role: m.role, text: m.text })),
          portfolioContext: portfolioContext.payload,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        const failedStats = recordGeminiRequestResult({
          ok: false,
          statusCode: response.status,
          errorMessage: data?.error || `Customization request failed (${response.status}).`,
        });
        setGeminiUsage({ ...failedStats, rpmCount: countRecentRpm(failedStats) });
        if (response.status === 429) {
          setGeminiStatus((prev) => ({
            ...prev,
            keyValid: false,
            statusCode: 429,
            error: data?.error || 'Rate limit reached (429).',
          }));
        }
        throw new Error(data?.error || `Customization request failed (${response.status}).`);
      }

      const okStats = recordGeminiRequestResult({
        ok: true,
        statusCode: 200,
        model: data.model,
        usage: data.usage,
      });
      setGeminiUsage({ ...okStats, rpmCount: countRecentRpm(okStats) });
      setGeminiStatus((prev) => ({
        ...prev,
        loading: false,
        keyValid: true,
        statusCode: 200,
        model: data.model || prev.model,
        error: '',
      }));

      const generated = buildResumePdf(data.resume, data.layout);
      const blobUrl = URL.createObjectURL(generated.blob);
      const baseTitle = resumeState.fileName.replace(/\.pdf$/i, '');
      const editedFileName = `${baseTitle}_EDITED_${generated.pageCount}P.pdf`;

      setEditedPdf({
        url: blobUrl,
        base64: generated.base64,
        sizeBytes: generated.sizeBytes,
        pageCount: generated.pageCount,
        fillPct: generated.fillPct,
        resumeData: data.resume,
        layout: data.layout,
        fileName: editedFileName,
      });
      setViewingVersion('edited');
      setShowPdfPreview(true);

      const nextHistory = await addResumeHistoryEntry({
        fileName: editedFileName,
        source: 'ai-edited',
        sizeBytes: generated.sizeBytes,
        pageCount: generated.pageCount,
        fillPct: generated.fillPct,
        prompt: promptText,
        base64: generated.base64,
        resumeData: data.resume,
        layout: data.layout,
      });
      setHistoryEntries(nextHistory);

      setChatMessages((prev) => [
        ...prev,
        {
          id: `a-${Date.now()}`,
          role: 'assistant',
          text: data.assistantReply || 'Resume text and layout updated.',
          pageCount: generated.pageCount,
          pageTarget: data.layout?.pageTarget || generated.pageCount,
        },
      ]);
      showToast(
        `Updated resume generated (${generated.pageCount} page${generated.pageCount === 1 ? '' : 's'}) and loaded into the viewer above!`
      );
    } catch (error) {
      setChatError(error?.message || 'Unable to customize resume right now.');
    } finally {
      setIsCustomizing(false);
    }
  };

  const openApplyModal = (targetOverride = null) => {
    const target = targetOverride || {
      fileName: activeFileName,
      base64: activeResumeBase64,
      sizeBytes: activeSizeBytes,
      pageCount: editedPdf && viewingVersion === 'edited' ? editedPdf.pageCount : null,
      fillPct: editedPdf && viewingVersion === 'edited' ? editedPdf.fillPct : null,
      sourceLabel:
        editedPdf && viewingVersion === 'edited'
          ? 'AI-Edited PDF'
          : resumeState.source === 'upload'
            ? 'Uploaded PDF'
            : 'Active Portfolio PDF',
    };
    if (!target?.base64) return;
    setApplyTarget(target);
    setApplyPasscode('');
    setApplyError('');
    setShowPasscodeText(false);
    setApplyModalOpen(true);
  };

  const handleConfirmApplyToPortfolio = async (event) => {
    event?.preventDefault();
    if (!applyTarget?.base64 || isApplyingToPortfolio) return;

    if (!applyPasscode) {
      setApplyError('Please enter the passcode.');
      return;
    }

    setIsApplyingToPortfolio(true);
    setApplyError('');

    try {
      const response = await fetch('/api/apply-resume', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          passcode: applyPasscode,
          resumeBase64: applyTarget.base64,
          fileName: applyTarget.fileName,
        }),
      });

      const data = await response.json().catch(() => ({}));
      if (!response.ok) {
        throw new Error(data?.error || `Failed to apply resume (${response.status}).`);
      }

      await setActivePortfolioResume({
        mode: data.mode,
        fileName: applyTarget.fileName,
        sizeBytes: applyTarget.sizeBytes,
        base64: applyTarget.base64,
        appliedAt: data.appliedAt,
      });

      const fingerprint = buildPdfFingerprint(applyTarget.base64, applyTarget.sizeBytes);
      let updatedHistory = await addResumeHistoryEntry({
        fileName: applyTarget.fileName,
        source: applyTarget.sourceLabel === 'AI-Edited PDF' ? 'ai-edited' : 'applied',
        sizeBytes: applyTarget.sizeBytes,
        pageCount: applyTarget.pageCount,
        fillPct: applyTarget.fillPct,
        appliedToPortfolio: true,
        base64: applyTarget.base64,
        skipIfSameFingerprint: true,
      });
      updatedHistory = await markHistoryApplied(fingerprint, applyTarget.fileName);
      setHistoryEntries(updatedHistory);

      setApplyModalOpen(false);
      setApplyPasscode('');
      showToast(
        data.message ||
          'Resume applied to portfolio downloads! Hero Download & Resume Modal now serve this PDF.',
      );
      setReloadToken((n) => n + 1);
    } catch (error) {
      setApplyError(error?.message || 'Unable to verify passcode or apply PDF.');
    } finally {
      setIsApplyingToPortfolio(false);
    }
  };

  const handleRestoreHistoryEntry = (entry) => {
    if (!entry?.base64) return;
    const blob = base64ToBlob(entry.base64);
    const objectUrl = URL.createObjectURL(blob);

    if (entry.source === 'ai-edited' && entry.resumeData) {
      setEditedPdf({
        url: objectUrl,
        base64: entry.base64,
        sizeBytes: entry.sizeBytes || blob.size,
        pageCount: entry.pageCount || 1,
        fillPct: entry.fillPct ?? 90,
        resumeData: entry.resumeData,
        layout: entry.layout || { pageTarget: entry.pageCount || 1 },
        fileName: entry.fileName,
      });
      setViewingVersion('edited');
    } else {
      setEditedPdf(null);
      setViewingVersion('original');
      setResumeState({
        status: 'ready',
        source: 'upload',
        fileName: entry.fileName,
        sizeBytes: entry.sizeBytes || blob.size,
        base64: entry.base64,
        previewUrl: objectUrl,
        customObjectUrl: objectUrl,
        error: '',
      });
    }

    setShowPdfPreview(true);
    setShowHistoryModal(false);
    showToast(`Loaded "${entry.fileName}" from PDF history into the viewer.`);
  };

  const handleDownloadHistoryEntry = (entry) => {
    if (!entry?.base64) return;
    const blob = base64ToBlob(entry.base64);
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = entry.fileName || 'resume.pdf';
    document.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  const handleDeleteHistoryEntry = async (id) => {
    const next = await deleteResumeHistoryEntry(id);
    setHistoryEntries(next);
  };

  const handleClearHistory = async () => {
    await clearResumeHistory();
    setHistoryEntries([]);
    showToast('Cleared PDF upload & edit history.');
  };

  const handleCopy = async (key, text) => {
    if (!text) return;
    try {
      await navigator.clipboard.writeText(text);
      setCopiedKey(key);
      setTimeout(() => {
        setCopiedKey((current) => (current === key ? '' : current));
      }, 2000);
    } catch {
      // Clipboard API unavailable
    }
  };

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) {
        clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const showToast = (message) => {
    setToastMessage(message);
    if (toastTimerRef.current) {
      clearTimeout(toastTimerRef.current);
    }
    toastTimerRef.current = setTimeout(() => {
      setToastMessage('');
    }, 6000);
  };

  const normalizeValidHttpUrl = (raw) => {
    const trimmed = String(raw || '').trim();
    if (!trimmed) return null;
    try {
      const parsed = new URL(trimmed);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
      return null;
    } catch {
      return null;
    }
  };

  const handleSaveCanvaUrl = (event) => {
    event?.preventDefault();
    const valid = normalizeValidHttpUrl(canvaDraftUrl);
    if (!valid) {
      setCanvaUrlStatus('invalid');
      return;
    }
    setCanvaUrl(valid);
    setCanvaDraftUrl(valid);
    try {
      localStorage.setItem(CANVA_STORAGE_KEY, valid);
    } catch {
      // localStorage unavailable
    }
    setCanvaUrlStatus('saved');
    setTimeout(() => {
      setCanvaUrlStatus((curr) => (curr === 'saved' ? '' : curr));
    }, 2500);
  };

  const handleResetCanvaUrl = () => {
    setCanvaUrl(DEFAULT_CANVA_URL);
    setCanvaDraftUrl(DEFAULT_CANVA_URL);
    try {
      localStorage.removeItem(CANVA_STORAGE_KEY);
    } catch {
      // localStorage unavailable
    }
    setCanvaUrlStatus('reset');
    setTimeout(() => {
      setCanvaUrlStatus((curr) => (curr === 'reset' ? '' : curr));
    }, 2000);
  };

  const canvaUpdateText = useMemo(() => {
    if (!analysisResult) {
      const topFeatured = featuredProjects
        .map((p) => `• ${p.title} (${p.category}): ${p.description}`)
        .join('\n');
      const allTech = bentoCategories
        .map((c) => `${c.title}: ${(c.items || []).map((i) => (typeof i === 'object' ? i.name : i)).join(', ')}`)
        .join('\n');
      return [
        'PORTFOLIO HIGHLIGHTS TO ADD IN CANVA',
        '===================================',
        '',
        'FEATURED PROJECTS:',
        topFeatured,
        '',
        'TECH STACKS & PROJECTS:',
        allTech,
      ].join('\n');
    }

    const projects = analysisResult?.missingProjectsAndSkills?.missingProjects || [];
    const skills = analysisResult?.missingProjectsAndSkills?.missingSkills || [];
    const rewrites = analysisResult?.sectionRewrites || [];

    const lines = ['RESUME UPDATES — READY TO PASTE IN CANVA', '========================================'];

    if (projects.length > 0) {
      lines.push('', 'NEW PROJECTS TO ADD:');
      for (const proj of projects) {
        const linkPart = proj.url && /^https?:\/\//i.test(proj.url) ? ` (${proj.url})` : '';
        lines.push(`• ${proj.name}${linkPart}: ${proj.suggestedResumeLine}`);
      }
    }

    if (skills.length > 0) {
      lines.push('', 'MISSING SKILLS TO INCLUDE:');
      lines.push(skills.map((s) => s.skill).join(', '));
    }

    if (rewrites.length > 0) {
      lines.push('', 'REWRITTEN SECTIONS ("AFTER"):');
      for (const rw of rewrites) {
        lines.push(`[${rw.section}]`);
        lines.push(`• ${rw.after}`);
      }
    }

    return lines.join('\n');
  }, [analysisResult]);

  const handleOpenInCanva = () => {
    const validTarget = normalizeValidHttpUrl(canvaDraftUrl) || canvaUrl || DEFAULT_CANVA_URL;
    if (validTarget !== canvaUrl) {
      setCanvaUrl(validTarget);
      setCanvaDraftUrl(validTarget);
      try {
        localStorage.setItem(CANVA_STORAGE_KEY, validTarget);
      } catch {
        // localStorage unavailable
      }
    }

    if (navigator.clipboard?.writeText) {
      navigator.clipboard
        .writeText(canvaUpdateText)
        .then(() => {
          showToast(
            analysisResult
              ? 'Updated resume sections copied to clipboard! Opening Canva — press Ctrl+V to paste into your template.'
              : 'Portfolio highlights copied to clipboard! Opening Canva — run AI analysis above for tailored bullet rewrites.'
          );
        })
        .catch(() => {
          showToast('Opening Canva — use the Copy buttons in the report to paste sections.');
        });
    } else {
      showToast('Opening Canva — use the Copy buttons in the report to paste sections.');
    }

    window.open(validTarget, '_blank', 'noopener,noreferrer');
  };

  const missingProjects = analysisResult?.missingProjectsAndSkills?.missingProjects || [];
  const missingSkills = analysisResult?.missingProjectsAndSkills?.missingSkills || [];
  const sectionRewrites = analysisResult?.sectionRewrites || [];
  const atsGaps = analysisResult?.atsAndFormattingGaps || [];

  return (
    <div className="relative min-h-screen w-full bg-black text-[#E8DFD8] font-sans selection:bg-[#cbb59d] selection:text-black overflow-x-clip px-5 sm:px-10 lg:px-16 py-10 sm:py-14 flex flex-col">
      {/* Ambient Radial Glows */}
      <div
        className="absolute top-20 left-1/4 w-[34rem] h-[34rem] rounded-full pointer-events-none"
        style={{ background: 'radial-gradient(circle, rgba(212,175,55,0.06) 0%, transparent 70%)' }}
      />
      <div
        className="absolute bottom-16 right-1/4 w-[28rem] h-[28rem] rounded-full pointer-events-none"
        style={{ background: 'radial-gradient(circle, rgba(140,109,79,0.05) 0%, transparent 70%)' }}
      />

      <div className="max-w-6xl mx-auto w-full relative z-10 flex-1 flex flex-col space-y-8">
        {/* Top Workspace Status Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#8C6D4F]/25">
          <div className="flex flex-wrap items-center gap-3.5">
            <a
              href="/"
              onClick={(e) => {
                if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) {
                  return;
                }
                e.preventDefault();
                window.history.pushState({}, '', '/');
                window.dispatchEvent(new PopStateEvent('popstate'));
                window.scrollTo({ top: 0, behavior: 'auto' });
              }}
              className="inline-flex items-center gap-2 px-3.5 py-1.5 rounded-sm border border-[#8C6D4F]/55 bg-[#120F0B] hover:border-[#D4AF37] hover:bg-[#D4AF37]/15 text-[10.5px] font-mono tracking-[0.18em] uppercase text-[#F7E7C4] hover:text-white transition-colors"
            >
              <ArrowLeft className="w-3.5 h-3.5 text-[#D4AF37]" />
              <span>Back to Home</span>
            </a>

            <span
              className="text-[11px] font-medium tracking-[0.35em] uppercase text-[#D4AF37]"
              style={{ fontFamily: "'Montserrat', sans-serif" }}
            >
              ADMIN WORKSPACE // 28122005
            </span>
            <div className="hidden sm:block w-16 h-[1px] bg-gradient-to-r from-[#D4AF37]/80 via-[#8C6D4F]/40 to-transparent" />
          </div>

          <span className="inline-flex items-center gap-2 px-3 py-1 rounded-sm border border-[#D4AF37]/40 bg-[#100D0B] text-[10px] font-mono tracking-[0.2em] uppercase text-[#F7E7C4]">
            <span className="w-1.5 h-1.5 rounded-full bg-emerald-400 shadow-[0_0_8px_#34d399]" />
            Protected Session
          </span>
        </div>

        {/* Workspace Header */}
        <header className="flex flex-col md:flex-row md:items-end justify-between gap-4">
          <div>
            <h1
              className="text-4xl sm:text-5xl md:text-6xl tracking-tight uppercase leading-[0.92] text-transparent bg-clip-text bg-gradient-to-b from-[#FFFFFF] via-[#E4DCD3] to-[#8C7B6B] mb-2.5"
              style={{ fontFamily: "'Bebas Neue', sans-serif" }}
            >
              Resume AI Analyzer &amp; Workspace
            </h1>
            <p
              className="text-xs sm:text-sm font-light text-[#A8988B] max-w-2xl leading-relaxed"
              style={{ fontFamily: "'Montserrat', sans-serif" }}
            >
              Automatically audits your portfolio resume against live projects and tech stacks using Gemini AI.
            </p>
          </div>
        </header>

        {/* Source & Action Control Deck (Aligned Equal-Height Cards) */}
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-5 items-stretch">
          {/* Card 1: Loaded Resume & Upload Controls */}
          <div className="lg:col-span-7 relative rounded-xl border border-[#8C6D4F]/45 bg-[#0E0C0A]/95 p-6 sm:p-7 shadow-[0_14px_34px_rgba(0,0,0,0.88)] overflow-hidden flex flex-col justify-between gap-5">
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#D4AF37]/50 to-transparent" />
            <div className="absolute top-0 left-0 w-2.5 h-2.5 border-t border-l border-[#D4AF37]/50" />
            <div className="absolute bottom-0 right-0 w-2.5 h-2.5 border-b border-r border-[#D4AF37]/50" />

            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 min-h-[26px]">
                <span className="text-[10px] font-mono tracking-[0.25em] uppercase text-[#D4AF37]">
                  01 // ACTIVE RESUME PDF
                </span>

                {resumeState.status === 'loading' && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm border border-[#8C6D4F]/40 bg-[#17130F] text-[10px] font-mono text-[#C4B5A5]">
                    <Loader2 className="w-3 h-3 animate-spin text-[#D4AF37]" />
                    Loading /resume.pdf
                  </span>
                )}
                {resumeState.status === 'ready' && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm border border-emerald-500/40 bg-emerald-500/10 text-[10px] font-mono text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" />
                    {resumeState.source === 'portfolio' ? 'Portfolio PDF Auto-Loaded' : 'Custom PDF Loaded'}
                  </span>
                )}
                {resumeState.status === 'error' && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm border border-red-500/40 bg-red-500/10 text-[10px] font-mono text-red-300">
                    <AlertTriangle className="w-3 h-3" />
                    PDF Load Error
                  </span>
                )}
              </div>

              <div className="min-h-[84px] p-4 rounded-lg border border-[#8C6D4F]/30 bg-[#070605] flex items-center justify-between gap-4">
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className="w-10 h-10 rounded-md border border-[#D4AF37]/35 bg-[#16120D] flex items-center justify-center text-[#D4AF37] shrink-0">
                    <FileText className="w-5 h-5" />
                  </div>
                  <div className="min-w-0">
                    <p
                      className="text-sm font-medium text-[#F7E7C4] truncate"
                      style={{ fontFamily: "'Montserrat', sans-serif" }}
                    >
                      {resumeState.fileName}
                    </p>
                    <p className="text-[11px] font-mono text-[#A8988B] mt-0.5 truncate">
                      {resumeState.status === 'ready'
                        ? `${formatBytes(resumeState.sizeBytes)} · Source: ${
                            resumeState.source === 'portfolio' ? '/resume.pdf' : 'Local Upload'
                          }`
                        : resumeState.error || 'Fetching existing portfolio resume...'}
                    </p>
                  </div>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3 pt-1">
              <input
                ref={fileInputRef}
                type="file"
                accept="application/pdf,.pdf"
                onChange={handleFileUpload}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-[44px] inline-flex items-center gap-2 px-4 rounded-sm border border-[#8C6D4F]/55 bg-[#16120E] hover:border-[#D4AF37] text-[#F7E7C4] hover:text-white text-[10.5px] font-medium tracking-[0.16em] uppercase transition-colors cursor-pointer"
                style={{ fontFamily: "'Montserrat', sans-serif" }}
              >
                <UploadCloud className="w-4 h-4 text-[#D4AF37]" />
                <span>Upload Different PDF</span>
              </button>

              <button
                type="button"
                onClick={() => setShowHistoryModal(true)}
                className="h-[44px] inline-flex items-center gap-1.5 px-4 rounded-sm border border-[#8C6D4F]/50 bg-[#14100C] hover:border-[#D4AF37] text-[10.5px] font-mono tracking-[0.14em] uppercase text-[#E8D7C5] hover:text-white transition-colors cursor-pointer"
              >
                <History className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>History ({historyEntries.length})</span>
              </button>

              {resumeState.status === 'ready' && (
                <button
                  type="button"
                  onClick={() => setShowPdfPreview((v) => !v)}
                  className="h-[44px] inline-flex items-center gap-1.5 px-4 rounded-sm border border-[#8C6D4F]/45 bg-[#14100C] hover:border-[#D4AF37] text-[10.5px] font-mono tracking-[0.14em] uppercase text-[#E8D7C5] hover:text-white transition-colors cursor-pointer"
                >
                  {showPdfPreview ? <EyeOff className="w-3.5 h-3.5 text-[#D4AF37]" /> : <Eye className="w-3.5 h-3.5 text-[#D4AF37]" />}
                  <span>{showPdfPreview ? 'Hide Full-Page PDF' : 'Show Full-Page PDF'}</span>
                </button>
              )}

              {resumeState.source === 'upload' && (
                <button
                  type="button"
                  onClick={handleResetToPortfolioPdf}
                  className="h-[44px] inline-flex items-center gap-1.5 px-3.5 rounded-sm border border-[#8C6D4F]/35 bg-transparent hover:border-[#8C6D4F] text-[#A8988B] hover:text-[#E8DFD8] text-[10.5px] font-mono tracking-[0.14em] uppercase transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>Reset</span>
                </button>
              )}
            </div>
          </div>

          {/* Card 2: Portfolio Context & Gemini Action */}
          <div className="lg:col-span-5 relative rounded-xl border border-[#8C6D4F]/45 bg-[#0E0C0A]/95 p-6 sm:p-7 shadow-[0_14px_34px_rgba(0,0,0,0.88)] overflow-hidden flex flex-col justify-between gap-5">
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#D4AF37]/50 to-transparent" />
            <div className="absolute top-0 right-0 w-2.5 h-2.5 border-t border-r border-[#D4AF37]/50" />
            <div className="absolute bottom-0 left-0 w-2.5 h-2.5 border-b border-l border-[#D4AF37]/50" />

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-2 min-h-[26px]">
                <span className="text-[10px] font-mono tracking-[0.25em] uppercase text-[#D4AF37]">
                  02 // PORTFOLIO GROUNDING
                </span>
                <button
                  type="button"
                  onClick={() => setShowContextPreview((v) => !v)}
                  className="text-[10px] font-mono tracking-[0.14em] uppercase text-[#A8988B] hover:text-[#F7E7C4] underline underline-offset-4 cursor-pointer"
                >
                  {showContextPreview ? 'Hide Data' : 'Inspect Data'}
                </button>
              </div>

              <div className="grid grid-cols-2 gap-3 min-h-[84px]">
                <div className="p-3.5 rounded-lg border border-[#8C6D4F]/30 bg-[#070605] flex flex-col justify-center">
                  <span className="block text-[9.5px] font-mono text-[#A8988B] uppercase">Featured Works</span>
                  <span className="text-xl font-normal text-[#F7E7C4] mt-0.5" style={{ fontFamily: "'Bebas Neue', sans-serif" }}>
                    {portfolioContext.summaryCounts.featuredCount} Projects
                  </span>
                </div>
                <div className="p-3.5 rounded-lg border border-[#8C6D4F]/30 bg-[#070605] flex flex-col justify-center">
                  <span className="block text-[9.5px] font-mono text-[#A8988B] uppercase">Tech Matrix</span>
                  <span className="text-xl font-normal text-[#F7E7C4] mt-0.5" style={{ fontFamily: "'Bebas Neue', sans-serif" }}>
                    {portfolioContext.summaryCounts.totalCategorizedProjects} Items · {portfolioContext.summaryCounts.categoryCount} Domains
                  </span>
                </div>
              </div>
            </div>

            <div className="pt-1">
              <button
                type="button"
                onClick={handleAnalyze}
                disabled={isAnalyzing || resumeState.status !== 'ready'}
                className="h-[44px] w-full inline-flex items-center justify-center gap-2.5 px-5 rounded-sm border border-[#D4AF37] bg-[#D4AF37] hover:bg-[#c49f2c] disabled:opacity-50 disabled:cursor-not-allowed text-black text-[11px] font-semibold tracking-[0.2em] uppercase transition-all shadow-[0_0_24px_rgba(212,175,55,0.22)] cursor-pointer"
                style={{ fontFamily: "'Montserrat', sans-serif" }}
              >
                {isAnalyzing ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Analyzing with Gemini AI...</span>
                  </>
                ) : (
                  <>
                    <Sparkles className="w-4 h-4" />
                    <span>Analyze Resume with AI</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Collapsible Portfolio Data Inspector (Full Width so top cards stay aligned) */}
        {showContextPreview && (
          <div className="rounded-xl border border-[#8C6D4F]/40 bg-[#0E0C0A]/95 p-5 text-[11.5px] font-mono text-[#C4B5A5] space-y-2 shadow-[0_14px_34px_rgba(0,0,0,0.88)]">
            <div>
              <span className="text-[#D4AF37]">Featured:</span>{' '}
              {featuredProjects.map((p) => p.title).join(', ')}
            </div>
            <div>
              <span className="text-[#D4AF37]">Categories:</span>{' '}
              {bentoCategories.map((c) => c.title).join(' · ')}
            </div>
            <div>
              <span className="text-[#D4AF37]">Experience:</span>{' '}
              {experienceData.map((e) => `${e.title} @ ${e.organization}`).join(' | ')}
            </div>
          </div>
        )}

        {/* Highlighted Full-Page PDF Viewer (Aligned Full Width Below Top Cards) */}
        {showPdfPreview && resumeState.status === 'ready' && activePreviewUrl && (
          <section className="relative rounded-xl border border-[#D4AF37]/65 bg-[#0E0C0A]/95 shadow-[0_18px_48px_rgba(0,0,0,0.92),0_0_32px_rgba(212,175,55,0.12)] overflow-hidden">
            {/* Highlighted Gold Top Edge & Corner Pins */}
            <div className="h-[2px] w-full bg-gradient-to-r from-[#8C6D4F]/40 via-[#D4AF37] to-[#8C6D4F]/40" />
            <div className="absolute top-0 left-0 w-3 h-3 border-t-2 border-l-2 border-[#D4AF37]" />
            <div className="absolute top-0 right-0 w-3 h-3 border-t-2 border-r-2 border-[#D4AF37]" />
            <div className="absolute bottom-0 left-0 w-3 h-3 border-b-2 border-l-2 border-[#D4AF37]" />
            <div className="absolute bottom-0 right-0 w-3 h-3 border-b-2 border-r-2 border-[#D4AF37]" />

            {/* Full-Page Viewer Toolbar */}
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#D4AF37]/25 bg-[#120F0B]">
              <div className="flex flex-wrap items-center gap-3">
                <span className="inline-flex items-center gap-2 px-2.5 py-1 rounded-sm border border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[10px] font-mono tracking-[0.2em] uppercase text-[#F7E7C4]">
                  <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37] shadow-[0_0_8px_#D4AF37]" />
                  {editedPdf && viewingVersion === 'edited'
                    ? `AI-Edited PDF · ${editedPdf.pageCount} Page${editedPdf.pageCount === 1 ? '' : 's'} · ${editedPdf.fillPct}% Fill`
                    : 'Full-Page Resume Viewer'}
                </span>
                <span className="text-xs font-mono text-[#C4B5A5] truncate max-w-xs sm:max-w-md">
                  {activeFileName} ({formatBytes(activeSizeBytes)})
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {editedPdf && (
                  <button
                    type="button"
                    onClick={() =>
                      setViewingVersion((v) => (v === 'edited' ? 'original' : 'edited'))
                    }
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-emerald-500/45 bg-emerald-500/10 hover:border-emerald-400 text-[10px] font-mono tracking-[0.14em] uppercase text-emerald-200 transition-colors cursor-pointer"
                  >
                    <span>
                      {viewingVersion === 'edited' ? 'View Original PDF' : 'View AI-Edited PDF'}
                    </span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setPdfFitMode((m) => (m === 'Fit' ? 'FitH' : 'Fit'))}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-[#8C6D4F]/45 bg-[#16120E] hover:border-[#D4AF37] text-[10px] font-mono tracking-[0.14em] uppercase text-[#E8D7C5] hover:text-white transition-colors cursor-pointer"
                >
                  <span>{pdfFitMode === 'Fit' ? 'Zoom: Fit Page' : 'Zoom: Fit Width'}</span>
                </button>

                {analysisResult && (
                  <button
                    type="button"
                    onClick={() => setSplitHighlightView((v) => !v)}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border text-[10px] font-mono tracking-[0.14em] uppercase transition-colors cursor-pointer ${
                      splitHighlightView
                        ? 'border-[#D4AF37] bg-[#D4AF37]/20 text-[#F7E7C4]'
                        : 'border-[#8C6D4F]/45 bg-[#16120E] text-[#C4B5A5] hover:border-[#D4AF37]'
                    }`}
                  >
                    <Sparkles className="w-3 h-3 text-[#D4AF37]" />
                    <span>{splitHighlightView ? 'AI Highlights: On' : 'Show AI Highlights'}</span>
                  </button>
                )}

                <a
                  href={activePreviewUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-[#8C6D4F]/45 bg-[#16120E] hover:border-[#D4AF37] text-[10px] font-mono tracking-[0.14em] uppercase text-[#E8D7C5] hover:text-white transition-colors"
                >
                  <ExternalLink className="w-3 h-3 text-[#D4AF37]" />
                  <span>Open Tab</span>
                </a>

                <a
                  href={activePreviewUrl}
                  download={activeFileName}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-[#D4AF37]/50 bg-[#D4AF37]/15 hover:bg-[#D4AF37]/25 text-[10px] font-mono tracking-[0.14em] uppercase text-[#F7E7C4] hover:text-white transition-colors"
                >
                  <Download className="w-3 h-3 text-[#D4AF37]" />
                  <span>Download</span>
                </a>

                <button
                  type="button"
                  disabled={!activeResumeBase64}
                  onClick={() => openApplyModal()}
                  className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-sm border border-[#D4AF37] bg-[#D4AF37] hover:bg-[#c49f2c] disabled:opacity-50 text-black text-[10px] font-semibold font-mono tracking-[0.14em] uppercase transition-colors shadow-[0_0_16px_rgba(212,175,55,0.22)] cursor-pointer"
                >
                  <Globe className="w-3 h-3" />
                  <span>Apply to Portfolio</span>
                </button>
              </div>
            </div>

            {/* Highlighted Full-Page PDF Container (Split with AI Highlights once analyzed, or full width) */}
            <div className="grid grid-cols-1 lg:grid-cols-12 items-stretch bg-[#070605]">
              <div
                className={
                  analysisResult && splitHighlightView
                    ? 'lg:col-span-8 border-b lg:border-b-0 lg:border-r border-[#8C6D4F]/25'
                    : 'lg:col-span-12'
                }
              >
                <iframe
                  key={`${activePreviewUrl}-${pdfFitMode}`}
                  src={`${activePreviewUrl}#view=${pdfFitMode}&toolbar=1`}
                  title="Full-Page Resume PDF Preview"
                  className="w-full h-[600px] sm:h-[680px] border-0 bg-[#141210] block"
                />
              </div>

              {analysisResult && splitHighlightView && (
                <aside className="lg:col-span-4 p-5 sm:p-6 bg-[#0B0907] flex flex-col gap-4 h-[600px] sm:h-[680px] overflow-y-auto">
                  <div className="flex items-center justify-between border-b border-[#8C6D4F]/25 pb-3">
                    <span className="text-[10px] font-mono tracking-[0.22em] uppercase text-[#D4AF37]">
                      Highlighted Resume Updates
                    </span>
                    <span className="px-2 py-0.5 rounded-sm border border-[#D4AF37]/40 bg-[#D4AF37]/15 text-[10px] font-mono text-[#F7E7C4]">
                      {analysisResult.overallScore ?? '--'}/100
                    </span>
                  </div>

                  {sectionRewrites.map((rw, idx) => (
                    <div
                      key={`hl-rw-${idx}`}
                      className="rounded-lg border border-[#D4AF37]/45 bg-[#120F0A] p-3.5 space-y-2 shadow-[0_0_16px_rgba(212,175,55,0.08)]"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-[9.5px] font-mono uppercase tracking-[0.18em] text-[#D4AF37]">
                          {rw.section}
                        </span>
                        <button
                          type="button"
                          onClick={() => handleCopy(`hl-rw-${idx}`, rw.after)}
                          className="inline-flex items-center gap-1 text-[9.5px] font-mono text-[#F7E7C4] hover:text-white cursor-pointer"
                        >
                          {copiedKey === `hl-rw-${idx}` ? (
                            <>
                              <Check className="w-3 h-3 text-emerald-400" />
                              Copied
                            </>
                          ) : (
                            <>
                              <Copy className="w-3 h-3 text-[#D4AF37]" />
                              Copy
                            </>
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] text-zinc-400 line-through decoration-red-400/60 leading-relaxed">
                        {rw.before}
                      </p>
                      <p className="text-[11.5px] text-[#F7E7C4] bg-[#D4AF37]/10 border-l-2 border-[#D4AF37] pl-2.5 py-1.5 leading-relaxed">
                        {rw.after}
                      </p>
                    </div>
                  ))}

                  {missingProjects.length > 0 && (
                    <div className="rounded-lg border border-emerald-500/35 bg-emerald-950/15 p-3.5 space-y-2">
                      <span className="block text-[9.5px] font-mono uppercase tracking-[0.18em] text-emerald-300">
                        Add Missing Projects ({missingProjects.length})
                      </span>
                      {missingProjects.map((proj, idx) => (
                        <div
                          key={`hl-proj-${idx}`}
                          className="border-t border-emerald-500/20 pt-2 first:border-t-0 first:pt-0 space-y-1"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-medium text-[#F7E7C4]">{proj.name}</span>
                            <button
                              type="button"
                              onClick={() => handleCopy(`hl-proj-${idx}`, proj.suggestedResumeLine)}
                              className="inline-flex items-center gap-1 text-[9.5px] font-mono text-emerald-300 hover:text-white cursor-pointer"
                            >
                              {copiedKey === `hl-proj-${idx}` ? (
                                <>
                                  <Check className="w-3 h-3" />
                                  Copied
                                </>
                              ) : (
                                <>
                                  <Copy className="w-3 h-3" />
                                  Copy
                                </>
                              )}
                            </button>
                          </div>
                          <p className="text-[11px] text-[#C4B5A5] leading-relaxed">
                            {proj.suggestedResumeLine}
                          </p>
                        </div>
                      ))}
                    </div>
                  )}
                </aside>
              )}
            </div>
          </section>
        )}

        {/* AI Resume Customizer Chat Box (Edit Text & Page Layout Live) */}
        <section className="relative rounded-xl border border-[#D4AF37]/55 bg-[#0E0C0A]/95 p-6 sm:p-7 shadow-[0_14px_38px_rgba(0,0,0,0.9)] overflow-hidden space-y-4">
          <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#D4AF37]/70 to-transparent" />
          <div className="absolute top-0 left-0 w-2.5 h-2.5 border-t border-l border-[#D4AF37]/60" />
          <div className="absolute bottom-0 right-0 w-2.5 h-2.5 border-b border-r border-[#D4AF37]/60" />

          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 rounded-md border border-[#D4AF37]/45 bg-[#17130F] flex items-center justify-center text-[#D4AF37]">
                <MessageSquare className="w-4 h-4" />
              </div>
              <div>
                <h2
                  className="text-xl sm:text-2xl tracking-wide uppercase text-white leading-none"
                  style={{ fontFamily: "'Bebas Neue', sans-serif" }}
                >
                  AI Resume Customizer Chat
                </h2>
                <p
                  className="text-[11px] text-[#A8988B] font-light mt-0.5"
                  style={{ fontFamily: "'Montserrat', sans-serif" }}
                >
                  Customize resume text, merge sections, add portfolio projects, or condense cleanly into 1 page — regenerates your PDF live above.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              {editedPdf && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border border-emerald-500/40 bg-emerald-500/10 text-[10px] font-mono text-emerald-300">
                  <SlidersHorizontal className="w-3 h-3" />
                  Live Output: {editedPdf.pageCount} Page{editedPdf.pageCount === 1 ? '' : 's'} · {editedPdf.fillPct}% Full
                </span>
              )}
              {activeResumeBase64 && (
                <button
                  type="button"
                  onClick={() => openApplyModal()}
                  className="inline-flex items-center gap-1.5 px-3 py-1 rounded-sm border border-[#D4AF37] bg-[#D4AF37]/20 hover:bg-[#D4AF37] text-[#F7E7C4] hover:text-black text-[10px] font-mono font-semibold uppercase tracking-[0.12em] transition-colors cursor-pointer"
                >
                  <Lock className="w-3 h-3" />
                  <span>Apply to Portfolio</span>
                </button>
              )}
              {editedPdf && (
                <button
                  type="button"
                  onClick={() => {
                    setEditedPdf(null);
                    setViewingVersion('original');
                    setChatMessages([]);
                    setChatError('');
                  }}
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[#8C6D4F]/40 bg-[#16120E] hover:border-[#D4AF37] text-[10px] font-mono uppercase text-[#C4B5A5] hover:text-white transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3 h-3" />
                  <span>Revert PDF</span>
                </button>
              )}
            </div>
          </div>

          {/* Live Gemini API Key Limits & Daily Usage Meter */}
          <div className="rounded-lg border border-[#8C6D4F]/35 bg-[#070605]/95 px-4 py-3 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <span
                className={`inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm border text-[10px] font-mono uppercase tracking-[0.12em] ${
                  geminiStatus.loading
                    ? 'border-[#8C6D4F]/40 bg-[#17130F] text-[#C4B5A5]'
                    : geminiStatus.keyValid
                      ? 'border-emerald-500/45 bg-emerald-500/10 text-emerald-300'
                      : geminiStatus.statusCode === 429
                        ? 'border-red-500/50 bg-red-500/15 text-red-300'
                        : 'border-amber-500/45 bg-amber-500/10 text-amber-200'
                }`}
              >
                <span
                  className={`w-1.5 h-1.5 rounded-full ${
                    geminiStatus.loading
                      ? 'bg-[#D4AF37] animate-pulse'
                      : geminiStatus.keyValid
                        ? 'bg-emerald-400 shadow-[0_0_6px_#34d399]'
                        : 'bg-red-400'
                  }`}
                />
                {geminiStatus.loading
                  ? 'Checking Gemini Key...'
                  : geminiStatus.keyValid
                    ? 'Gemini API Key Active'
                    : geminiStatus.statusCode === 429
                      ? 'Rate Limit Reached (429)'
                      : geminiStatus.configured
                        ? `API Warning (${geminiStatus.statusCode || 'ERR'})`
                        : 'Missing GEMINI_API_KEY'}
              </span>

              <span className="inline-flex items-center gap-1.5 text-[10.5px] font-mono text-[#C4B5A5]">
                <Cpu className="w-3.5 h-3.5 text-[#D4AF37]" />
                {geminiStatus.displayName || geminiStatus.model}
                {geminiUsage.serviceTier ? ` · ${geminiUsage.serviceTier}` : ''}
              </span>

              {geminiStatus.inputTokenLimit && (
                <span className="text-[10.5px] font-mono text-[#A8988B]">
                  Window: {(geminiStatus.inputTokenLimit / 1024).toFixed(0)}K in /{' '}
                  {geminiStatus.outputTokenLimit ? `${Math.round(geminiStatus.outputTokenLimit / 1024)}K` : '--'} out
                </span>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-3 text-[10.5px] font-mono text-[#E8D7C5]">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-sm border border-[#8C6D4F]/30 bg-[#120F0B]">
                <Activity className="w-3 h-3 text-[#D4AF37]" />
                <span>
                  Today: <strong className="text-[#F7E7C4]">{geminiUsage.requestsToday}</strong> req ·{' '}
                  <strong className="text-[#F7E7C4]">
                    {geminiUsage.tokensToday.toLocaleString()}
                  </strong>{' '}
                  tok
                </span>
              </span>

              <span className="px-2.5 py-1 rounded-sm border border-[#8C6D4F]/30 bg-[#120F0B] text-[#C4B5A5]">
                Last Call:{' '}
                <strong className="text-[#F7E7C4]">
                  {geminiUsage.lastRequestTokens > 0
                    ? `${geminiUsage.lastRequestTokens.toLocaleString()} tok`
                    : '--'}
                </strong>{' '}
                · RPM (60s): <strong className="text-[#F7E7C4]">{geminiUsage.rpmCount ?? 0}</strong>
              </span>

              <button
                type="button"
                onClick={fetchGeminiStatus}
                title="Refresh Gemini API key status"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-sm border border-[#8C6D4F]/40 bg-[#16120E] hover:border-[#D4AF37] text-[#C4B5A5] hover:text-white transition-colors cursor-pointer"
              >
                <RefreshCw className="w-3 h-3 text-[#D4AF37]" />
                <span>Check</span>
              </button>
            </div>
          </div>

          {geminiStatus.error && !geminiStatus.keyValid && (
            <p className="text-[11px] font-mono text-amber-300/90 px-1">
              API Key Notice: {geminiStatus.error}
            </p>
          )}

          {/* Quick 1-Click Action Prompts */}
          <div className="flex flex-wrap gap-2">
            {CHAT_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                disabled={isCustomizing || resumeState.status !== 'ready'}
                onClick={() => handleSendChatInstruction(preset)}
                className="px-3 py-1.5 rounded-sm border border-[#8C6D4F]/45 bg-[#16120E] hover:border-[#D4AF37] hover:bg-[#D4AF37]/15 disabled:opacity-50 disabled:cursor-not-allowed text-[10.5px] font-mono text-[#E8D7C5] hover:text-white transition-colors cursor-pointer"
              >
                {preset}
              </button>
            ))}
          </div>

          {/* Conversation History */}
          {(chatMessages.length > 0 || isCustomizing) && (
            <div
              ref={chatScrollRef}
              className="max-h-60 overflow-y-auto rounded-lg border border-[#8C6D4F]/30 bg-[#070605] p-4 space-y-3"
            >
              {chatMessages.map((msg) => (
                <div
                  key={msg.id}
                  className={`flex ${msg.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-lg px-4 py-2.5 text-xs leading-relaxed ${
                      msg.role === 'user'
                        ? 'border border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F7E7C4]'
                        : 'border border-[#8C6D4F]/35 bg-[#13100C] text-[#D5CBC0]'
                    }`}
                    style={{ fontFamily: "'Montserrat', sans-serif" }}
                  >
                    <p>{msg.text}</p>
                    {msg.role === 'assistant' && msg.pageCount && (
                      <span className="inline-block mt-1.5 px-2 py-0.5 rounded-sm border border-emerald-500/35 bg-emerald-500/10 text-[9.5px] font-mono text-emerald-300">
                        Rendered {msg.pageCount} Page PDF above
                      </span>
                    )}
                  </div>
                </div>
              ))}

              {isCustomizing && (
                <div className="flex justify-start">
                  <div className="inline-flex items-center gap-2 rounded-lg border border-[#8C6D4F]/35 bg-[#13100C] px-4 py-2.5 text-xs font-mono text-[#C4B5A5]">
                    <Loader2 className="w-3.5 h-3.5 animate-spin text-[#D4AF37]" />
                    <span>Customizing content &amp; regenerating PDF...</span>
                  </div>
                </div>
              )}
            </div>
          )}

          {chatError && (
            <div className="rounded-md border border-red-500/40 bg-red-950/25 px-4 py-2.5 text-xs text-red-300 flex items-center gap-2">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>{chatError}</span>
            </div>
          )}

          {/* Chat Input Form */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSendChatInstruction();
            }}
            className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3"
          >
            <input
              type="text"
              value={chatInput}
              onChange={(e) => setChatInput(e.target.value)}
              disabled={isCustomizing || resumeState.status !== 'ready'}
              placeholder="e.g. Merge the content and fit everything cleanly on 1 page, add Taskapp..."
              aria-label="Resume customization prompt"
              className="flex-1 rounded-sm border border-[#8C6D4F]/45 bg-[#070605] px-4 py-3 text-xs sm:text-sm text-[#F7E7C4] placeholder-[#6B5D52] focus:border-[#D4AF37] focus:outline-none disabled:opacity-50"
              style={{ fontFamily: "'Montserrat', sans-serif" }}
            />
            <button
              type="submit"
              disabled={isCustomizing || !chatInput.trim() || resumeState.status !== 'ready'}
              className="h-[46px] inline-flex items-center justify-center gap-2 px-5 rounded-sm border border-[#D4AF37] bg-[#D4AF37] hover:bg-[#c49f2c] disabled:opacity-50 disabled:cursor-not-allowed text-black text-[10.5px] font-semibold tracking-[0.18em] uppercase transition-all cursor-pointer shrink-0"
              style={{ fontFamily: "'Montserrat', sans-serif" }}
            >
              {isCustomizing ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Applying...</span>
                </>
              ) : (
                <>
                  <Send className="w-3.5 h-3.5" />
                  <span>Apply to PDF</span>
                </>
              )}
            </button>
          </form>
        </section>

        {/* Error Alert */}
        {analysisError && (
          <div className="rounded-lg border border-red-500/40 bg-red-950/25 px-5 py-4 flex items-start gap-3 text-red-200">
            <AlertTriangle className="w-5 h-5 text-red-400 shrink-0 mt-0.5" />
            <div className="text-xs sm:text-sm font-light leading-relaxed" style={{ fontFamily: "'Montserrat', sans-serif" }}>
              <strong className="font-semibold text-red-300 block mb-0.5">Analysis Error</strong>
              {analysisError}
            </div>
          </div>
        )}

        {/* Initial Standby State before first AI analysis */}
        {!analysisResult && !isAnalyzing && (
          <div className="relative rounded-xl border border-[#8C6D4F]/45 bg-[#0E0C0A]/95 p-8 sm:p-10 shadow-[0_14px_34px_rgba(0,0,0,0.88)] overflow-hidden">
            <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#D4AF37]/60 to-transparent" />
            <div className="rounded-lg border border-dashed border-[#8C6D4F]/45 bg-[#070605]/80 px-6 py-10 text-center flex flex-col items-center">
              <div className="w-11 h-11 rounded-lg border border-[#D4AF37]/40 bg-[#17130F] flex items-center justify-center text-[#D4AF37] mb-4">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <p
                className="text-sm sm:text-base font-medium tracking-wide text-[#F7E7C4] mb-1.5"
                style={{ fontFamily: "'Montserrat', sans-serif" }}
              >
                Protected Route Verified — Ready for Resume Upload
              </p>
              <p
                className="text-xs text-[#A8988B] font-light max-w-lg leading-relaxed"
                style={{ fontFamily: "'Montserrat', sans-serif" }}
              >
                Click <span className="text-[#F7E7C4] font-medium">Analyze Resume with AI</span> above to compare your loaded PDF against your portfolio&apos;s featured builds, skills matrix, and experience timeline.
              </p>
            </div>
          </div>
        )}

        {/* Loading Skeleton */}
        {isAnalyzing && (
          <div className="relative rounded-xl border border-[#D4AF37]/40 bg-[#0E0C0A]/95 p-8 sm:p-10 shadow-[0_14px_34px_rgba(0,0,0,0.88)]">
            <div className="flex flex-col items-center justify-center py-8 text-center">
              <Loader2 className="w-8 h-8 animate-spin text-[#D4AF37] mb-4" />
              <p className="text-sm font-medium text-[#F7E7C4] mb-1" style={{ fontFamily: "'Montserrat', sans-serif" }}>
                Evaluating Resume Against {portfolioContext.summaryCounts.totalCategorizedProjects}+ Portfolio Projects...
              </p>
              <p className="text-xs font-mono text-[#A8988B]">
                Checking missing projects, bullet impact rewrites, and ATS formatting gaps
              </p>
            </div>
          </div>
        )}

        {/* Structured AI Improvement Report */}
        {analysisResult && !isAnalyzing && (
          <section className="space-y-6">
            {/* Overview & Readiness Score */}
            <div className="relative rounded-xl border border-[#D4AF37]/45 bg-[#0E0C0A]/95 p-6 sm:p-8 shadow-[0_14px_34px_rgba(0,0,0,0.88)] overflow-hidden">
              <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#D4AF37]/70 to-transparent" />
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="flex items-start gap-5">
                  <div className="shrink-0 w-20 h-20 rounded-xl border border-[#D4AF37]/60 bg-[#17130F] flex flex-col items-center justify-center">
                    <span
                      className="text-3xl leading-none text-[#F7E7C4]"
                      style={{ fontFamily: "'Bebas Neue', sans-serif" }}
                    >
                      {analysisResult.overallScore ?? '--'}
                    </span>
                    <span className="text-[9px] font-mono tracking-[0.2em] uppercase text-[#D4AF37] mt-1">
                      / 100 MATCH
                    </span>
                  </div>

                  <div>
                    <div className="flex flex-wrap items-center gap-2 mb-2">
                      <span className="text-[10px] font-mono tracking-[0.24em] uppercase text-[#D4AF37]">
                        EXECUTIVE RECRUITER BRIEF
                      </span>
                      {analysisMeta?.model && (
                        <span className="text-[9.5px] font-mono px-2 py-0.5 rounded-sm border border-[#8C6D4F]/40 bg-[#17130F] text-[#C4B5A5]">
                          {analysisMeta.model}
                        </span>
                      )}
                    </div>
                    <p
                      className="text-xs sm:text-sm text-[#D5CBC0] font-light leading-relaxed"
                      style={{ fontFamily: "'Montserrat', sans-serif" }}
                    >
                      {analysisResult.executiveSummary}
                    </p>
                  </div>
                </div>

                {analysisResult.markdownReport && (
                  <button
                    type="button"
                    onClick={() => handleCopy('markdown-report', analysisResult.markdownReport)}
                    className="shrink-0 inline-flex items-center gap-2 px-4 py-2.5 rounded-sm border border-[#8C6D4F]/60 bg-[#16120E] hover:border-[#D4AF37] text-[#F7E7C4] hover:text-white text-[10px] font-mono tracking-[0.18em] uppercase transition-colors cursor-pointer"
                  >
                    {copiedKey === 'markdown-report' ? (
                      <>
                        <Check className="w-3.5 h-3.5 text-emerald-400" />
                        <span>Copied Markdown</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3.5 h-3.5 text-[#D4AF37]" />
                        <span>Copy Markdown Report</span>
                      </>
                    )}
                  </button>
                )}
              </div>
            </div>

            {/* 1. Missing Projects & Skills */}
            <div className="relative rounded-xl border border-[#8C6D4F]/45 bg-[#0E0C0A]/95 p-6 sm:p-8 shadow-[0_14px_34px_rgba(0,0,0,0.88)]">
              <div className="flex items-center gap-2.5 mb-5">
                <Layers className="w-4 h-4 text-[#D4AF37]" />
                <h2
                  className="text-2xl sm:text-3xl tracking-wide uppercase text-white"
                  style={{ fontFamily: "'Bebas Neue', sans-serif" }}
                >
                  Missing Projects &amp; Skills
                </h2>
              </div>

              {/* Missing Skills Chips */}
              {missingSkills.length > 0 && (
                <div className="mb-6 pb-6 border-b border-[#8C6D4F]/25">
                  <div className="flex flex-wrap items-center justify-between gap-2 mb-3">
                    <span className="block text-[10px] font-mono tracking-[0.22em] uppercase text-[#A8988B]">
                      Portfolio Skills Missing or Underrepresented on Resume
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        handleCopy(
                          'missing-skills',
                          missingSkills.map((s) => s.skill).join(', ')
                        )
                      }
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-sm border border-[#8C6D4F]/40 bg-[#16120E] hover:border-[#D4AF37] text-[9.5px] font-mono uppercase text-[#C4B5A5] hover:text-white transition-colors cursor-pointer"
                    >
                      {copiedKey === 'missing-skills' ? (
                        <>
                          <Check className="w-3 h-3 text-emerald-400" />
                          <span>Copied Skills</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-[#D4AF37]" />
                          <span>Copy All Skills</span>
                        </>
                      )}
                    </button>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {missingSkills.map((item, idx) => (
                      <span
                        key={`${item.skill}-${idx}`}
                        className={`inline-flex items-center gap-2 px-3 py-1.5 rounded-sm border text-[11px] font-mono ${priorityClasses(
                          item.priority
                        )}`}
                      >
                        <span className="font-semibold">{item.skill}</span>
                        <span className="opacity-70 text-[9.5px] uppercase">
                          · {item.sourceCategory} ({item.priority})
                        </span>
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Missing Projects Cards */}
              {missingProjects.length > 0 ? (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                  {missingProjects.map((proj, idx) => (
                    <div
                      key={`${proj.name}-${idx}`}
                      className="rounded-lg border border-[#8C6D4F]/35 bg-[#070605] p-5 flex flex-col justify-between gap-3"
                    >
                      <div>
                        <div className="flex items-start justify-between gap-2 mb-2">
                          <div>
                            <span className="text-[9.5px] font-mono tracking-[0.2em] uppercase text-[#D4AF37]">
                              {proj.category}
                            </span>
                            <h3
                              className="text-xl tracking-wide text-white uppercase"
                              style={{ fontFamily: "'Bebas Neue', sans-serif" }}
                            >
                              {proj.name}
                            </h3>
                          </div>
                          {proj.url && /^https?:\/\//i.test(proj.url) && (
                            <a
                              href={proj.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="text-[#A8988B] hover:text-[#D4AF37] transition-colors"
                              aria-label={`Open ${proj.name}`}
                            >
                              <ExternalLink className="w-4 h-4" />
                            </a>
                          )}
                        </div>
                        <p
                          className="text-xs text-[#A8988B] font-light leading-relaxed mb-3"
                          style={{ fontFamily: "'Montserrat', sans-serif" }}
                        >
                          {proj.reason}
                        </p>
                      </div>

                      <div className="p-3 rounded-sm border border-[#8C6D4F]/30 bg-[#110E0B]">
                        <div className="flex items-center justify-between gap-2 mb-1">
                          <span className="text-[9px] font-mono tracking-[0.18em] uppercase text-[#D4AF37]">
                            Suggested Resume Bullet
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(`proj-${idx}`, proj.suggestedResumeLine)}
                            className="text-[9.5px] font-mono text-[#C4B5A5] hover:text-white inline-flex items-center gap-1 cursor-pointer"
                          >
                            {copiedKey === `proj-${idx}` ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                        <p
                          className="text-[11.5px] text-[#E8DFD8] font-light leading-relaxed"
                          style={{ fontFamily: "'Montserrat', sans-serif" }}
                        >
                          {proj.suggestedResumeLine}
                        </p>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-xs font-mono text-[#A8988B]">
                  No major missing portfolio projects flagged.
                </p>
              )}
            </div>

            {/* 2. Section-by-Section Changes (Before vs After) */}
            <div className="relative rounded-xl border border-[#8C6D4F]/45 bg-[#0E0C0A]/95 p-6 sm:p-8 shadow-[0_14px_34px_rgba(0,0,0,0.88)]">
              <div className="flex items-center gap-2.5 mb-5">
                <Wrench className="w-4 h-4 text-[#D4AF37]" />
                <h2
                  className="text-2xl sm:text-3xl tracking-wide uppercase text-white"
                  style={{ fontFamily: "'Bebas Neue', sans-serif" }}
                >
                  Section-by-Section Changes (Before vs After)
                </h2>
              </div>

              <div className="space-y-4">
                {sectionRewrites.map((rw, idx) => (
                  <div
                    key={`${rw.section}-${idx}`}
                    className="rounded-lg border border-[#8C6D4F]/35 bg-[#070605] p-5 space-y-3"
                  >
                    <div className="flex items-center justify-between gap-3">
                      <span className="text-[10px] font-mono tracking-[0.22em] uppercase text-[#D4AF37]">
                        {rw.section}
                      </span>
                      <button
                        type="button"
                        onClick={() => handleCopy(`rw-${idx}`, rw.after)}
                        className="inline-flex items-center gap-1 text-[10px] font-mono text-[#C4B5A5] hover:text-white cursor-pointer"
                      >
                        {copiedKey === `rw-${idx}` ? (
                          <>
                            <Check className="w-3 h-3 text-emerald-400" />
                            Copied After
                          </>
                        ) : (
                          <>
                            <Copy className="w-3 h-3 text-[#D4AF37]" />
                            Copy After
                          </>
                        )}
                      </button>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                      <div className="p-3.5 rounded-sm border border-zinc-800 bg-zinc-950/80">
                        <span className="block text-[9px] font-mono tracking-[0.2em] uppercase text-zinc-500 mb-1.5">
                          Before (Current Resume)
                        </span>
                        <p
                          className="text-xs text-zinc-400 font-light leading-relaxed"
                          style={{ fontFamily: "'Montserrat', sans-serif" }}
                        >
                          {rw.before}
                        </p>
                      </div>

                      <div className="p-3.5 rounded-sm border border-[#D4AF37]/40 bg-[#14100B]">
                        <div className="flex items-center justify-between gap-2 mb-1.5">
                          <span className="block text-[9px] font-mono tracking-[0.2em] uppercase text-[#D4AF37]">
                            After (Recommended Rewrite)
                          </span>
                          <button
                            type="button"
                            onClick={() => handleCopy(`rw-after-${idx}`, rw.after)}
                            className="inline-flex items-center gap-1 text-[9.5px] font-mono text-[#F7E7C4] hover:text-white cursor-pointer"
                          >
                            {copiedKey === `rw-after-${idx}` ? (
                              <>
                                <Check className="w-3 h-3 text-emerald-400" />
                                Copied
                              </>
                            ) : (
                              <>
                                <Copy className="w-3 h-3 text-[#D4AF37]" />
                                Copy
                              </>
                            )}
                          </button>
                        </div>
                        <p
                          className="text-xs text-[#F7E7C4] font-light leading-relaxed"
                          style={{ fontFamily: "'Montserrat', sans-serif" }}
                        >
                          {rw.after}
                        </p>
                      </div>
                    </div>

                    <p
                      className="text-[11px] text-[#A8988B] font-light leading-relaxed"
                      style={{ fontFamily: "'Montserrat', sans-serif" }}
                    >
                      <span className="font-mono uppercase text-[9.5px] text-[#8C6D4F] mr-2">Rationale:</span>
                      {rw.impactRationale}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* 3. ATS & Formatting Gaps */}
            <div className="relative rounded-xl border border-[#8C6D4F]/45 bg-[#0E0C0A]/95 p-6 sm:p-8 shadow-[0_14px_34px_rgba(0,0,0,0.88)]">
              <div className="flex items-center gap-2.5 mb-5">
                <SearchCheck className="w-4 h-4 text-[#D4AF37]" />
                <h2
                  className="text-2xl sm:text-3xl tracking-wide uppercase text-white"
                  style={{ fontFamily: "'Bebas Neue', sans-serif" }}
                >
                  ATS &amp; Formatting Gaps
                </h2>
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {atsGaps.map((gap, idx) => (
                  <div
                    key={`${gap.issue}-${idx}`}
                    className="rounded-lg border border-[#8C6D4F]/35 bg-[#070605] p-5 space-y-2.5"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <h3
                        className="text-sm font-medium text-[#F7E7C4]"
                        style={{ fontFamily: "'Montserrat', sans-serif" }}
                      >
                        {gap.issue}
                      </h3>
                      <span
                        className={`shrink-0 px-2 py-0.5 rounded-sm border text-[9.5px] font-mono uppercase ${severityClasses(
                          gap.severity
                        )}`}
                      >
                        {gap.severity}
                      </span>
                    </div>
                    <p
                      className="text-xs text-[#A8988B] font-light leading-relaxed"
                      style={{ fontFamily: "'Montserrat', sans-serif" }}
                    >
                      {gap.recommendation}
                    </p>
                  </div>
                ))}
              </div>
            </div>
          </section>
        )}

        {/* Step 3 Section: Canva Design URL Config & One-Click Handoff */}
        <div className="relative rounded-xl border border-[#D4AF37]/45 bg-[#0E0C0A]/95 p-6 sm:p-8 shadow-[0_14px_34px_rgba(0,0,0,0.88)] overflow-hidden space-y-5">
          <div className="absolute top-0 left-0 right-0 h-[1px] bg-gradient-to-r from-transparent via-[#D4AF37]/60 to-transparent" />
          <div className="absolute top-0 left-0 w-2.5 h-2.5 border-t border-l border-[#D4AF37]/50" />
          <div className="absolute bottom-0 right-0 w-2.5 h-2.5 border-b border-r border-[#D4AF37]/50" />

          <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <div className="flex flex-wrap items-center gap-2.5 mb-1.5">
                <span className="text-[10px] font-mono tracking-[0.24em] uppercase text-[#D4AF37]">
                  03 // VISUAL RESUME DESIGN HANDOFF (CANVA)
                </span>
                {detectedCanvaId && (
                  <span className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-sm border border-emerald-500/40 bg-emerald-500/10 text-[9.5px] font-mono text-emerald-300">
                    <CheckCircle2 className="w-3 h-3" />
                    PDF Design ID: {detectedCanvaId}
                  </span>
                )}
              </div>
              <p
                className="text-xs sm:text-sm text-[#A8988B] font-light max-w-2xl"
                style={{ fontFamily: "'Montserrat', sans-serif" }}
              >
                Auto-detected from your PDF metadata when available, or paste your Canva edit link below. Clicking{' '}
                <span className="text-[#F7E7C4] font-medium">Open &amp; Edit in Canva</span> copies all recommended updates and opens your Canva editor directly.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2.5 shrink-0">
              {activePreviewUrl && (
                <a
                  href={activePreviewUrl}
                  download={activeFileName}
                  className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-sm border border-[#8C6D4F]/45 bg-[#16120E] hover:border-[#D4AF37] text-[#C4B5A5] hover:text-white text-[10px] font-mono tracking-[0.14em] uppercase transition-colors"
                >
                  <Download className="w-3.5 h-3.5 text-[#D4AF37]" />
                  <span>Download PDF</span>
                </a>
              )}
              <a
                href={CANVA_PROJECTS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2 rounded-sm border border-[#8C6D4F]/45 bg-[#16120E] hover:border-[#D4AF37] text-[#C4B5A5] hover:text-white text-[10px] font-mono tracking-[0.14em] uppercase transition-colors"
              >
                <ExternalLink className="w-3.5 h-3.5 text-[#D4AF37]" />
                <span>Upload PDF in Canva</span>
              </a>
              <button
                type="button"
                onClick={() => handleCopy('canva-package', canvaUpdateText)}
                className="inline-flex items-center justify-center gap-2 px-4 py-2 rounded-sm border border-[#8C6D4F]/50 bg-[#16120E] hover:border-[#D4AF37] text-[#E8D7C5] hover:text-white text-[10px] font-mono tracking-[0.16em] uppercase transition-colors cursor-pointer"
              >
                {copiedKey === 'canva-package' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Copied All Updates</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Copy Update Package</span>
                  </>
                )}
              </button>
            </div>
          </div>

          <form onSubmit={handleSaveCanvaUrl} className="flex flex-col lg:flex-row items-stretch lg:items-center gap-3">
            <div className="flex-1 flex items-center gap-2 rounded-sm border border-[#8C6D4F]/45 bg-[#070605] px-3.5 py-2.5 focus-within:border-[#D4AF37] transition-colors">
              <Link2 className="w-4 h-4 text-[#D4AF37] shrink-0" />
              <input
                type="url"
                value={canvaDraftUrl}
                onChange={(e) => {
                  setCanvaDraftUrl(e.target.value);
                  if (canvaUrlStatus) setCanvaUrlStatus('');
                }}
                placeholder="https://www.canva.com/design/your-design-id/edit"
                aria-label="Canva Resume Edit URL"
                className="w-full bg-transparent text-xs font-mono text-[#F7E7C4] placeholder-[#6B5D52] focus:outline-none"
              />
            </div>

            <div className="flex flex-wrap sm:flex-nowrap items-center gap-2.5">
              <button
                type="submit"
                className="inline-flex items-center justify-center gap-1.5 px-4 py-3 rounded-sm border border-[#8C6D4F]/60 bg-[#16120E] hover:border-[#D4AF37] text-[#F7E7C4] hover:text-white text-[10.5px] font-mono tracking-[0.16em] uppercase transition-colors cursor-pointer"
              >
                {canvaUrlStatus === 'saved' ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-emerald-400" />
                    <span>Saved</span>
                  </>
                ) : (
                  <>
                    <Save className="w-3.5 h-3.5 text-[#D4AF37]" />
                    <span>Save Link</span>
                  </>
                )}
              </button>

              {canvaUrl !== DEFAULT_CANVA_URL && (
                <button
                  type="button"
                  onClick={handleResetCanvaUrl}
                  title="Reset to default Canva URL"
                  className="inline-flex items-center justify-center gap-1 px-3 py-3 rounded-sm border border-[#8C6D4F]/35 bg-transparent hover:border-[#8C6D4F] text-[#A8988B] hover:text-[#E8DFD8] text-[10.5px] font-mono uppercase transition-colors cursor-pointer"
                >
                  <RotateCcw className="w-3.5 h-3.5" />
                </button>
              )}

              <button
                type="button"
                onClick={handleOpenInCanva}
                className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-3 rounded-sm border border-[#D4AF37] bg-[#D4AF37] hover:bg-[#c49f2c] text-black text-[10.5px] font-semibold tracking-[0.18em] uppercase transition-all shadow-[0_0_24px_rgba(212,175,55,0.22)] cursor-pointer"
                style={{ fontFamily: "'Montserrat', sans-serif" }}
              >
                <span>Open &amp; Edit in Canva</span>
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>
          </form>

          {canvaUrlStatus === 'invalid' && (
            <p className="text-[11px] font-mono text-red-400">
              Enter a valid http:// or https:// Canva URL to save.
            </p>
          )}
          {canvaUrlStatus === 'reset' && (
            <p className="text-[11px] font-mono text-[#A8988B]">
              Reset Canva link to default ({DEFAULT_CANVA_URL}).
            </p>
          )}
        </div>
      </div>

      {/* Apply to Portfolio Passcode Modal */}
      {applyModalOpen && applyTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
          onClick={() => !isApplyingToPortfolio && setApplyModalOpen(false)}
        >
          <div
            className="relative w-full max-w-md rounded-xl border border-[#D4AF37]/65 bg-[#0E0C0A] p-6 sm:p-7 shadow-[0_24px_60px_rgba(0,0,0,0.95),0_0_35px_rgba(212,175,55,0.18)] space-y-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-md border border-[#D4AF37]/50 bg-[#17130F] flex items-center justify-center text-[#D4AF37]">
                  <Lock className="w-4 h-4" />
                </div>
                <div>
                  <h3
                    className="text-xl tracking-wide uppercase text-white leading-none"
                    style={{ fontFamily: "'Bebas Neue', sans-serif" }}
                  >
                    Apply to Portfolio Downloads
                  </h3>
                  <p className="text-[11px] font-mono text-[#A8988B] mt-0.5">
                    Passcode required to publish live to portfolio
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={isApplyingToPortfolio}
                onClick={() => setApplyModalOpen(false)}
                aria-label="Close passcode dialog"
                className="text-[#A8988B] hover:text-white transition-colors cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-lg border border-[#8C6D4F]/35 bg-[#070605] p-3.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-mono uppercase tracking-[0.16em] text-[#D4AF37]">
                  {applyTarget.sourceLabel || 'Selected PDF'}
                </span>
                {applyTarget.pageCount && (
                  <span className="text-[10px] font-mono text-emerald-300">
                    {applyTarget.pageCount} Page{applyTarget.pageCount === 1 ? '' : 's'}
                    {applyTarget.fillPct ? ` · ${applyTarget.fillPct}% Full` : ''}
                  </span>
                )}
              </div>
              <p className="text-xs font-medium text-[#F7E7C4] truncate">{applyTarget.fileName}</p>
              <p className="text-[11px] font-mono text-[#A8988B]">
                {formatBytes(applyTarget.sizeBytes)} · Updates Hero Download &amp; Resume Modal
              </p>
            </div>

            <form onSubmit={handleConfirmApplyToPortfolio} className="space-y-4">
              <div className="space-y-1.5">
                <label
                  htmlFor="portfolio-apply-passcode"
                  className="block text-[10.5px] font-mono uppercase tracking-[0.16em] text-[#C4B5A5]"
                >
                  Enter Passcode
                </label>
                <div className="flex items-center rounded-sm border border-[#8C6D4F]/55 bg-[#070605] focus-within:border-[#D4AF37]">
                  <input
                    id="portfolio-apply-passcode"
                    type={showPasscodeText ? 'text' : 'password'}
                    autoFocus
                    value={applyPasscode}
                    onChange={(e) => {
                      setApplyPasscode(e.target.value);
                      if (applyError) setApplyError('');
                    }}
                    placeholder="Enter authorization passcode..."
                    className="flex-1 bg-transparent px-3.5 py-2.5 text-sm font-mono text-[#F7E7C4] placeholder-[#6B5D52] focus:outline-none"
                  />
                  <button
                    type="button"
                    onClick={() => setShowPasscodeText((v) => !v)}
                    aria-label={showPasscodeText ? 'Hide passcode' : 'Show passcode'}
                    className="px-3 text-[#A8988B] hover:text-[#F7E7C4] transition-colors cursor-pointer"
                  >
                    {showPasscodeText ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                  </button>
                </div>
              </div>

              {applyError && (
                <div className="rounded-md border border-red-500/45 bg-red-950/30 px-3.5 py-2.5 text-xs text-red-300 flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{applyError}</span>
                </div>
              )}

              <div className="flex items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  disabled={isApplyingToPortfolio}
                  onClick={() => setApplyModalOpen(false)}
                  className="px-4 py-2.5 rounded-sm border border-[#8C6D4F]/45 bg-[#16120E] hover:border-[#8C6D4F] text-[#C4B5A5] hover:text-white text-[10.5px] font-mono uppercase tracking-[0.14em] transition-colors cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isApplyingToPortfolio || !applyPasscode}
                  className="inline-flex items-center gap-2 px-5 py-2.5 rounded-sm border border-[#D4AF37] bg-[#D4AF37] hover:bg-[#c49f2c] disabled:opacity-50 text-black text-[10.5px] font-semibold uppercase tracking-[0.16em] transition-colors cursor-pointer"
                  style={{ fontFamily: "'Montserrat', sans-serif" }}
                >
                  {isApplyingToPortfolio ? (
                    <>
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      <span>Applying...</span>
                    </>
                  ) : (
                    <>
                      <Globe className="w-3.5 h-3.5" />
                      <span>Verify &amp; Apply</span>
                    </>
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* PDF Upload & Edit History Modal */}
      {showHistoryModal && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-md"
          onClick={() => setShowHistoryModal(false)}
        >
          <div
            className="relative w-full max-w-3xl max-h-[85vh] rounded-xl border border-[#D4AF37]/55 bg-[#0E0C0A] shadow-[0_24px_60px_rgba(0,0,0,0.95)] flex flex-col overflow-hidden"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-[#8C6D4F]/30 bg-[#120F0B]">
              <div className="flex items-center gap-2.5">
                <div className="w-8 h-8 rounded-md border border-[#D4AF37]/45 bg-[#17130F] flex items-center justify-center text-[#D4AF37]">
                  <History className="w-4 h-4" />
                </div>
                <div>
                  <h3
                    className="text-xl tracking-wide uppercase text-white leading-none"
                    style={{ fontFamily: "'Bebas Neue', sans-serif" }}
                  >
                    Uploaded &amp; Generated PDF History
                  </h3>
                  <p className="text-[11px] font-mono text-[#A8988B] mt-0.5">
                    {historyEntries.length} saved PDF{historyEntries.length === 1 ? '' : 's'} stored locally in browser vault
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2">
                {historyEntries.length > 0 && (
                  <button
                    type="button"
                    onClick={handleClearHistory}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-sm border border-red-500/40 bg-red-500/10 hover:bg-red-500/20 text-[10px] font-mono uppercase text-red-300 transition-colors cursor-pointer"
                  >
                    <Trash2 className="w-3 h-3" />
                    <span>Clear All</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setShowHistoryModal(false)}
                  aria-label="Close history modal"
                  className="p-1.5 rounded-sm text-[#A8988B] hover:text-white hover:bg-white/5 transition-colors cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6 space-y-3 bg-[#080705]">
              {historyEntries.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#8C6D4F]/35 bg-[#0E0C0A] p-8 text-center">
                  <History className="w-7 h-7 text-[#8C6D4F] mx-auto mb-2.5" />
                  <p className="text-sm text-[#F7E7C4] font-medium">No PDF history recorded yet</p>
                  <p className="text-xs text-[#A8988B] mt-1">
                    Upload a resume PDF or generate an edit in the Customizer Chat to track versions here.
                  </p>
                </div>
              ) : (
                historyEntries.map((entry) => {
                  const sourceBadge =
                    entry.source === 'ai-edited'
                      ? {
                          label: 'AI-Edited PDF',
                          cls: 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300',
                        }
                      : entry.source === 'upload'
                        ? {
                            label: 'Uploaded PDF',
                            cls: 'border-[#D4AF37]/50 bg-[#D4AF37]/15 text-[#F7E7C4]',
                          }
                        : entry.source === 'applied'
                          ? {
                              label: 'Applied Version',
                              cls: 'border-emerald-500/45 bg-emerald-500/15 text-emerald-200',
                            }
                          : {
                              label: 'Portfolio Baseline',
                              cls: 'border-[#8C6D4F]/45 bg-[#17130F] text-[#C4B5A5]',
                            };

                  return (
                    <div
                      key={entry.id}
                      className="rounded-lg border border-[#8C6D4F]/35 bg-[#0E0C0A] p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:border-[#D4AF37]/50 transition-colors"
                    >
                      <div className="space-y-1.5 min-w-0">
                        <div className="flex flex-wrap items-center gap-2">
                          <span
                            className={`px-2 py-0.5 rounded-sm border text-[9.5px] font-mono uppercase ${sourceBadge.cls}`}
                          >
                            {sourceBadge.label}
                          </span>
                          {entry.appliedToPortfolio && (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-sm border border-[#D4AF37] bg-[#D4AF37]/20 text-[9.5px] font-mono uppercase text-[#F7E7C4]">
                              <Globe className="w-2.5 h-2.5" />
                              Live on Portfolio
                            </span>
                          )}
                          {entry.pageCount && (
                            <span className="text-[10px] font-mono text-[#A8988B]">
                              {entry.pageCount} Page{entry.pageCount === 1 ? '' : 's'}
                              {entry.fillPct ? ` · ${entry.fillPct}% Full` : ''}
                            </span>
                          )}
                        </div>

                        <p className="text-sm font-medium text-[#F7E7C4] truncate">
                          {entry.fileName}
                        </p>

                        <p className="text-[11px] font-mono text-[#A8988B]">
                          {formatBytes(entry.sizeBytes)} ·{' '}
                          {entry.createdAt ? new Date(entry.createdAt).toLocaleString() : 'Unknown time'}
                        </p>

                        {entry.prompt && (
                          <p className="text-[11px] text-[#C4B5A5] italic truncate max-w-xl">
                            &ldquo;{entry.prompt}&rdquo;
                          </p>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleRestoreHistoryEntry(entry)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-[#8C6D4F]/50 bg-[#16120E] hover:border-[#D4AF37] text-[10px] font-mono uppercase text-[#E8D7C5] hover:text-white transition-colors cursor-pointer"
                        >
                          <Eye className="w-3 h-3 text-[#D4AF37]" />
                          <span>Load</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDownloadHistoryEntry(entry)}
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-[#8C6D4F]/45 bg-[#16120E] hover:border-[#D4AF37] text-[10px] font-mono uppercase text-[#E8D7C5] hover:text-white transition-colors cursor-pointer"
                        >
                          <Download className="w-3 h-3 text-[#D4AF37]" />
                          <span>Save</span>
                        </button>

                        <button
                          type="button"
                          onClick={() =>
                            openApplyModal({
                              fileName: entry.fileName,
                              base64: entry.base64,
                              sizeBytes: entry.sizeBytes,
                              pageCount: entry.pageCount,
                              fillPct: entry.fillPct,
                              sourceLabel: sourceBadge.label,
                            })
                          }
                          className="inline-flex items-center gap-1 px-3 py-1.5 rounded-sm border border-[#D4AF37]/60 bg-[#D4AF37]/15 hover:bg-[#D4AF37] text-[10px] font-mono uppercase text-[#F7E7C4] hover:text-black transition-colors cursor-pointer"
                        >
                          <Globe className="w-3 h-3" />
                          <span>Apply</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleDeleteHistoryEntry(entry.id)}
                          aria-label={`Delete ${entry.fileName} from history`}
                          className="p-1.5 rounded-sm border border-[#8C6D4F]/35 bg-transparent hover:border-red-500/60 text-[#A8988B] hover:text-red-300 transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          </div>
        </div>
      )}

      {/* Obsidian & Gold Toast Banner */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-6 right-6 z-50 max-w-md rounded-lg border border-[#D4AF37]/80 bg-[#0E0C0A]/95 px-5 py-4 shadow-[0_18px_45px_rgba(0,0,0,0.92),0_0_25px_rgba(212,175,55,0.18)] backdrop-blur-md flex items-start gap-3"
        >
          <CheckCircle2 className="w-5 h-5 text-[#D4AF37] shrink-0 mt-0.5" />
          <p
            className="text-xs sm:text-[13px] text-[#F7E7C4] font-normal leading-relaxed flex-1"
            style={{ fontFamily: "'Montserrat', sans-serif" }}
          >
            {toastMessage}
          </p>
          <button
            type="button"
            onClick={() => setToastMessage('')}
            aria-label="Dismiss notification"
            className="text-[#A8988B] hover:text-white transition-colors cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}
    </div>
  );
}
