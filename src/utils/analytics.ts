/**
 * Google Analytics 4 (GA4) Integration & Event Tracking
 * Life Recovery Society (liferecoverysociety.org)
 */

declare global {
  interface Window {
    dataLayer: any[];
    gtag: (...args: any[]) => void;
  }
}

// Environment variable or fallback placeholder
export const GA_MEASUREMENT_ID =
  (import.meta.env.VITE_GA_MEASUREMENT_ID as string) || '';

let isInitialized = false;

/**
 * Initialize Google Analytics 4 dynamically
 */
export const initGA = (measurementId: string = GA_MEASUREMENT_ID): void => {
  if (typeof window === 'undefined') return;
  if (isInitialized) return;

  const id = measurementId.trim();
  if (!id || id === 'G-XXXXXXXXXX') {
    // Analytics ID not configured yet; logs in development for verification
    if (import.meta.env.DEV) {
      console.info(
        '[Analytics] GA4 Measurement ID not set. Set VITE_GA_MEASUREMENT_ID in .env or Netlify.'
      );
    }
    return;
  }

  // Inject Google Tag script tag
  const script = document.createElement('script');
  script.async = true;
  script.src = `https://www.googletagmanager.com/gtag/js?id=${encodeURIComponent(id)}`;
  document.head.appendChild(script);

  // Initialize dataLayer
  window.dataLayer = window.dataLayer || [];
  window.gtag = function gtag() {
    window.dataLayer.push(arguments);
  };
  window.gtag('js', new Date());

  // Configure default GA4 tracking
  window.gtag('config', id, {
    send_page_view: false, // Managed manually via React Router for single-page apps
    anonymize_ip: true,
    cookie_flags: 'SameSite=None;Secure',
  });

  isInitialized = true;
  if (import.meta.env.DEV) {
    console.info(`[Analytics] Google Analytics 4 initialized with ID: ${id}`);
  }
};

/**
 * Track Page Views across React Router navigation
 */
export const trackPageView = (
  path: string,
  title: string = document.title
): void => {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;

  window.gtag('event', 'page_view', {
    page_path: path,
    page_title: title,
    page_location: window.location.href,
  });

  if (import.meta.env.DEV) {
    console.info(`[Analytics] PageView: ${path} - "${title}"`);
  }
};

/**
 * Track custom events (e.g. applications, donations, phone calls, document downloads)
 */
export const trackEvent = (
  eventName: string,
  eventParams: Record<string, any> = {}
): void => {
  if (typeof window === 'undefined' || typeof window.gtag !== 'function') return;

  window.gtag('event', eventName, eventParams);

  if (import.meta.env.DEV) {
    console.info(`[Analytics] Event: ${eventName}`, eventParams);
  }
};

// Common Conversion & Engagement Event Helpers
export const AnalyticsEvents = {
  // User starts or submits admissions application
  trackApplicationClick: (source: string = 'unknown') => {
    trackEvent('begin_application', {
      source,
      category: 'admissions',
      label: 'Made for More Recovery Residence',
    });
  },

  // User clicks emergency crisis lines (988, Ohio CareLine)
  trackCrisisCall: (type: '988' | 'ohio_careline' | 'text_home') => {
    trackEvent('crisis_line_click', {
      crisis_type: type,
      category: 'emergency_assistance',
    });
  },

  // User clicks direct contact phone or email
  trackContactAction: (method: 'phone' | 'email', value: string) => {
    trackEvent('contact_click', {
      method,
      value,
      category: 'engagement',
    });
  },

  // User clicks to view or partner with Hope Dealers street outreach
  trackHopeDealersClick: (action: string) => {
    trackEvent('hope_dealers_interaction', {
      action,
      category: 'street_ministry',
    });
  },

  // User clicks external community resource directory
  trackResourceDirectoryClick: () => {
    trackEvent('outbound_click', {
      destination: 'chillicothecommunityresources.com',
      category: 'community_resources',
    });
  },

  // User prints or exports community impact report
  trackImpactExport: (format: 'print' | 'pdf' | 'csv') => {
    trackEvent('impact_report_export', {
      format,
      category: 'community_impact',
    });
  },
};
