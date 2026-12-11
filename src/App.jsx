import { useState, useEffect } from 'react';
import { AnimatePresence } from 'framer-motion';
import Lenis from 'lenis';
import Loader from './components/Loader';
import Navbar from './components/Navbar';
import HeroSection from './components/HeroSection';
import AboutSection from './components/AboutSection';
import ProjectsSection from './components/ProjectsSection';
import SkillsSection from './components/SkillsSection';
import ExperienceSection from './components/ExperienceSection';
import ContactSection from './components/ContactSection';
import ResumeModal from './components/ResumeModal';
import ResumeWorkspace from './pages/ResumeWorkspace';

const normalizePath = (pathname) => pathname.replace(/\/+$/, '') || '/';

export default function App() {
  const [pathname, setPathname] = useState(() => normalizePath(window.location.pathname));
  const isWorkspaceRoute = pathname === '/28122005';
  const [isLoading, setIsLoading] = useState(() => pathname !== '/28122005');

  useEffect(() => {
    const handlePopState = () => {
      setPathname(normalizePath(window.location.pathname));
    };
    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, []);

  // Initialize single global Lenis smooth scroll on main portfolio route
  useEffect(() => {
    if (isWorkspaceRoute || isLoading) return;

    const lenis = new Lenis({
      duration: 1.0,
      easing: (t) => Math.min(1, 1.001 - Math.pow(2, -10 * t)),
      smoothWheel: true,
      wheelMultiplier: 1.0,
      touchMultiplier: 1.5,
    });

    window.__lenis = lenis;

    let rafId;
    function raf(time) {
      lenis.raf(time);
      rafId = requestAnimationFrame(raf);
    }
    rafId = requestAnimationFrame(raf);

    return () => {
      lenis.destroy();
      cancelAnimationFrame(rafId);
      delete window.__lenis;
    };
  }, [isWorkspaceRoute, isLoading]);

  if (isWorkspaceRoute) {
    return <ResumeWorkspace />;
  }

  return (
    <>
      {/* Signature Preloader Screen */}
      <AnimatePresence mode="wait">
        {isLoading && <Loader onComplete={() => setIsLoading(false)} />}
      </AnimatePresence>

      {/* Main Page */}
      {!isLoading && (
        <div className="w-full min-h-screen bg-black text-[#E8DFD8] relative selection:bg-[#cbb59d] selection:text-black overflow-x-clip">
          <Navbar />
          <HeroSection />
          <AboutSection />
          <ProjectsSection />
          <SkillsSection />
          <ExperienceSection />
          <ContactSection />
          <ResumeModal />
        </div>
      )}
    </>
  );
}
