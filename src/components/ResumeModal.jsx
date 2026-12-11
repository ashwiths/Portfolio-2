import { useState, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { X, Download, ExternalLink } from 'lucide-react';
import {
  PORTFOLIO_RESUME_UPDATED_EVENT,
  resolvePortfolioResumeSource,
} from '../utils/resumeHistoryStore';

export default function ResumeModal() {
  const [isOpen, setIsOpen] = useState(false);
  const [resumeTarget, setResumeTarget] = useState({
    href: '/resume.pdf',
    iframeSrc: '/resume.pdf#toolbar=1',
    downloadName: 'INFANT ASHIL A UPDATED RESUME.pdf',
    objectUrl: null,
  });

  useEffect(() => {
    const handleOpen = () => setIsOpen(true);
    window.addEventListener('open-resume', handleOpen);
    return () => window.removeEventListener('open-resume', handleOpen);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function syncResumeSource() {
      const resolved = await resolvePortfolioResumeSource('INFANT ASHIL A UPDATED RESUME.pdf');
      if (cancelled) {
        if (resolved.objectUrl) URL.revokeObjectURL(resolved.objectUrl);
        return;
      }
      setResumeTarget((prev) => {
        if (prev.objectUrl && prev.objectUrl !== resolved.objectUrl) {
          URL.revokeObjectURL(prev.objectUrl);
        }
        return resolved;
      });
    }
    syncResumeSource();
    window.addEventListener(PORTFOLIO_RESUME_UPDATED_EVENT, syncResumeSource);
    window.addEventListener('storage', syncResumeSource);
    return () => {
      cancelled = true;
      window.removeEventListener(PORTFOLIO_RESUME_UPDATED_EVENT, syncResumeSource);
      window.removeEventListener('storage', syncResumeSource);
    };
  }, []);

  useEffect(() => {
    const url = resumeTarget.objectUrl;
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [resumeTarget.objectUrl]);

  return (
    <AnimatePresence>
      {isOpen && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[9999] flex items-center justify-center p-3 sm:p-6 md:p-10"
        >
          {/* Backdrop with strong blur */}
          <motion.div 
            initial={{ backdropFilter: 'blur(0px)' }}
            animate={{ backdropFilter: 'blur(16px)' }}
            exit={{ backdropFilter: 'blur(0px)' }}
            className="absolute inset-0 bg-black/80"
            onClick={() => setIsOpen(false)}
          />

          {/* Modal Content */}
          <motion.div
            initial={{ scale: 0.94, y: 20, opacity: 0 }}
            animate={{ scale: 1, y: 0, opacity: 1 }}
            exit={{ scale: 0.95, y: 10, opacity: 0 }}
            transition={{ type: "spring", damping: 25, stiffness: 300 }}
            className="relative w-full max-w-5xl h-[90vh] bg-[#0c0a09]/95 border border-[#8C6D4F]/40 rounded-2xl shadow-[0_0_50px_rgba(0,0,0,0.9)] overflow-hidden flex flex-col backdrop-blur-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Header */}
            <div className="flex items-center justify-between px-6 py-4 border-b border-[#8C6D4F]/25 bg-black/40">
              <div className="flex items-center gap-3">
                <span className="w-2 h-2 rounded-full bg-[#D4AF37] animate-pulse" />
                <h3 className="text-[#EAD8C7] font-medium text-sm sm:text-base tracking-[0.18em] uppercase" style={{ fontFamily: "'Montserrat', sans-serif" }}>
                  INFANT ASHIL A — RESUME
                </h3>
              </div>
              <div className="flex items-center gap-3">
                <a 
                  href={resumeTarget.href}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded border border-[#8C6D4F]/40 hover:border-[#D4AF37] text-[#C4B5A5] hover:text-[#FFF5EB] text-xs font-medium tracking-wider uppercase transition-colors cursor-pointer"
                >
                  <ExternalLink size={14} />
                  <span>Open New Tab</span>
                </a>
                <a 
                  href={resumeTarget.href}
                  download={resumeTarget.downloadName}
                  className="flex items-center gap-2 px-4 py-1.5 rounded bg-[#8C6D4F]/30 hover:bg-[#8C6D4F]/50 border border-[#8C6D4F]/70 hover:border-[#D4AF37] text-[#EAD8C7] hover:text-white text-xs font-medium tracking-wider uppercase transition-all shadow-[0_0_15px_rgba(212,175,55,0.15)] cursor-pointer"
                >
                  <Download size={14} />
                  <span>Download</span>
                </a>
                <button 
                  onClick={() => setIsOpen(false)}
                  className="p-1.5 rounded-full hover:bg-white/10 text-zinc-400 hover:text-white transition-colors cursor-pointer"
                  aria-label="Close modal"
                >
                  <X size={20} />
                </button>
              </div>
            </div>

            {/* PDF Viewer Container */}
            <div className="flex-1 w-full h-full bg-[#141210] relative">
              <iframe 
                src={resumeTarget.iframeSrc}
                title="Infant Ashil Resume PDF" 
                className="w-full h-full rounded-b-2xl border-0"
              />
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

