import React, { useEffect } from 'react';
import { useLocation } from 'react-router-dom';
import { siteConfig } from '../../config/siteConfig';

export interface BreadcrumbItem {
  name: string;
  item: string;
}

export interface SEOHeadProps {
  title?: string;
  description?: string;
  canonicalPath?: string;
  keywords?: string[];
  ogImage?: string;
  ogType?: 'website' | 'article';
  breadcrumbs?: BreadcrumbItem[];
  jsonLd?: Record<string, any> | Array<Record<string, any>>;
}

/**
 * SEOHead: Lightweight, zero-dependency Dynamic Head & Schema.org manager for React SPAs.
 * Dynamically updates document.title, meta tags, canonical URL, and JSON-LD structured data.
 */
export const SEOHead: React.FC<SEOHeadProps> = ({
  title,
  description,
  canonicalPath,
  keywords,
  ogImage = '/assets/lrs-logo.png',
  ogType = 'website',
  breadcrumbs,
  jsonLd,
}) => {
  const location = useLocation();

  useEffect(() => {
    // 1. Title
    const fullTitle = title
      ? `${title} | ${siteConfig.name}`
      : siteConfig.seo?.defaultTitle || `${siteConfig.name} | Level II Recovery Residence & Sober Living`;
    document.title = fullTitle;

    // Helper to set or update <meta> tags
    const setMetaTag = (attrName: string, attrVal: string, content: string) => {
      let element = document.querySelector(`meta[${attrName}="${attrVal}"]`);
      if (!element) {
        element = document.createElement('meta');
        element.setAttribute(attrName, attrVal);
        document.head.appendChild(element);
      }
      element.setAttribute('content', content);
    };

    // Helper to set or update <link> tags
    const setLinkTag = (rel: string, href: string) => {
      let element = document.querySelector(`link[rel="${rel}"]`);
      if (!element) {
        element = document.createElement('link');
        element.setAttribute('rel', rel);
        document.head.appendChild(element);
      }
      element.setAttribute('href', href);
    };

    // 2. Canonical URL
    const cleanPath = canonicalPath || location.pathname;
    const absoluteCanonical = `${siteConfig.url}${cleanPath === '/' ? '' : cleanPath}`;
    setLinkTag('canonical', absoluteCanonical);

    // 3. Meta Description & Keywords
    const metaDesc =
      description ||
      siteConfig.seo?.defaultDescription ||
      siteConfig.mission;
    setMetaTag('name', 'description', metaDesc);

    const metaKeywords = keywords && keywords.length > 0
      ? keywords.join(', ')
      : siteConfig.seo?.keywords.join(', ') || '';
    if (metaKeywords) {
      setMetaTag('name', 'keywords', metaKeywords);
    }

    // 4. OpenGraph Tags
    const absoluteOgImage = ogImage.startsWith('http')
      ? ogImage
      : `${siteConfig.url}${ogImage.startsWith('/') ? '' : '/'}${ogImage}`;

    setMetaTag('property', 'og:title', fullTitle);
    setMetaTag('property', 'og:description', metaDesc);
    setMetaTag('property', 'og:url', absoluteCanonical);
    setMetaTag('property', 'og:type', ogType);
    setMetaTag('property', 'og:image', absoluteOgImage);
    setMetaTag('property', 'og:site_name', siteConfig.name);
    setMetaTag('property', 'og:locale', 'en_US');

    // 5. Twitter Card Tags
    setMetaTag('name', 'twitter:card', 'summary_large_image');
    setMetaTag('name', 'twitter:title', fullTitle);
    setMetaTag('name', 'twitter:description', metaDesc);
    setMetaTag('name', 'twitter:image', absoluteOgImage);

    // 6. Dynamic JSON-LD Structured Data
    const scriptsToInject: Array<Record<string, any>> = [];

    // Optional BreadcrumbList Schema
    if (breadcrumbs && breadcrumbs.length > 0) {
      const breadcrumbSchema = {
        '@context': 'https://schema.org',
        '@type': 'BreadcrumbList',
        itemListElement: breadcrumbs.map((b, index) => ({
          '@type': 'ListItem',
          position: index + 1,
          name: b.name,
          item: b.item.startsWith('http') ? b.item : `${siteConfig.url}${b.item}`,
        })),
      };
      scriptsToInject.push(breadcrumbSchema);
    }

    // Custom Page-Specific JSON-LD
    if (jsonLd) {
      if (Array.isArray(jsonLd)) {
        scriptsToInject.push(...jsonLd);
      } else {
        scriptsToInject.push(jsonLd);
      }
    }

    const scriptId = 'dynamic-page-seo-jsonld';
    let scriptTag = document.getElementById(scriptId) as HTMLScriptElement | null;

    if (scriptsToInject.length > 0) {
      if (!scriptTag) {
        scriptTag = document.createElement('script');
        scriptTag.id = scriptId;
        scriptTag.type = 'application/ld+json';
        document.head.appendChild(scriptTag);
      }
      scriptTag.text = JSON.stringify(
        scriptsToInject.length === 1 ? scriptsToInject[0] : scriptsToInject,
        null,
        2
      );
    } else if (scriptTag) {
      scriptTag.remove();
    }
  }, [
    title,
    description,
    canonicalPath,
    keywords,
    ogImage,
    ogType,
    breadcrumbs,
    jsonLd,
    location.pathname,
  ]);

  return null;
};
