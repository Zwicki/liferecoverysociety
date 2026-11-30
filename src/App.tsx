import React, { Suspense, useEffect } from 'react';
import { BrowserRouter as Router, Routes, Route, useLocation } from 'react-router-dom';
import { Navbar } from './components/layout/Navbar';
import { Footer } from './components/layout/Footer';
import { HomePage } from './pages/HomePage';
import { AboutPage } from './pages/AboutPage';
import { MadeForMorePage } from './pages/MadeForMorePage';
import { CommunityImpactPage } from './pages/CommunityImpactPage';
import { AdmissionsPage } from './pages/AdmissionsPage';
import { PartnerPage } from './pages/PartnerPage';
import { ContactPage } from './pages/ContactPage';
import { TransparencyPage } from './pages/TransparencyPage';
import { PrivacyPolicyPage } from './pages/PrivacyPolicyPage';
import { TermsAndConditionsPage } from './pages/TermsAndConditionsPage';
import { initGA, trackPageView } from './utils/analytics';

// Board portal is a separate lazy chunk: public visitors never download board code or the Firebase SDK.
const BoardApp = React.lazy(() => import('./board/BoardApp'));

// Helper component to scroll to top & track pageviews whenever navigation changes
const NavigationTracker = () => {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
    // Do not send private board portal paths to analytics.
    if (!pathname.startsWith('/board')) trackPageView(pathname, document.title);
  }, [pathname]);

  return null;
};

const PublicShell: React.FC = () => (
  <div className="min-h-screen flex flex-col bg-slate-900 text-slate-100 selection:bg-phoenix-600 selection:text-white">
    <Navbar />
    <main className="flex-grow">
      <Routes>
        <Route path="/" element={<HomePage />} />
        <Route path="/about" element={<AboutPage />} />
        <Route path="/made-for-more" element={<MadeForMorePage />} />
        <Route path="/community-impact" element={<CommunityImpactPage />} />
        <Route path="/admissions" element={<AdmissionsPage />} />
        <Route path="/partner" element={<PartnerPage />} />
        <Route path="/contact" element={<ContactPage />} />
        <Route path="/transparency" element={<TransparencyPage />} />
        <Route path="/privacy-policy" element={<PrivacyPolicyPage />} />
        <Route path="/privacy" element={<PrivacyPolicyPage />} />
        <Route path="/terms-and-conditions" element={<TermsAndConditionsPage />} />
        <Route path="/terms" element={<TermsAndConditionsPage />} />
        <Route path="*" element={<HomePage />} />
      </Routes>
    </main>
    <Footer />
  </div>
);

export const App: React.FC = () => {
  useEffect(() => {
    // Initialize Google Analytics 4
    initGA();
  }, []);

  return (
    <Router>
      <NavigationTracker />
      <Routes>
        <Route
          path="/board/*"
          element={
            <Suspense fallback={<div className="min-h-screen bg-slate-950 flex items-center justify-center text-slate-400 text-sm">Loading board portal…</div>}>
              <BoardApp />
            </Suspense>
          }
        />
        <Route path="/*" element={<PublicShell />} />
      </Routes>
    </Router>
  );
};

export default App;
