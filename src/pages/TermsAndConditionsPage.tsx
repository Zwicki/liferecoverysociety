import React from 'react';
import { Link } from 'react-router-dom';
import { FileText, Mail, Phone, MapPin } from 'lucide-react';
import { SEOHead } from '../components/layout/SEOHead';
import { siteConfig } from '../config/siteConfig';

export const TermsAndConditionsPage: React.FC = () => {
  const effectiveDate = 'November 30, 2026';

  return (
    <div className="bg-slate-950 min-h-screen">
      <SEOHead
        title="Terms & Conditions | Life Recovery Society"
        description="Terms & Conditions and SMS Terms for Life Recovery Society, including opt-in, opt-out (STOP), HELP instructions, and messaging disclosures."
        canonicalPath="/terms-and-conditions"
        keywords={['Life Recovery Society terms and conditions', 'SMS terms', 'terms of service']}
        breadcrumbs={[
          { name: 'Home', item: '/' },
          { name: 'Terms & Conditions', item: '/terms-and-conditions' },
        ]}
      />

      <section className="border-b border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-amber-400 uppercase">
            <FileText className="w-4 h-4" /> Legal &amp; Messaging
          </div>
          <h1 className="mt-3 text-4xl font-extrabold text-white">Terms &amp; Conditions</h1>
          <p className="mt-4 text-base text-slate-300 max-w-2xl">
            Effective Date: {effectiveDate} · Registered Organization: <strong className="text-white">{siteConfig.name}</strong>
          </p>
        </div>
      </section>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10 text-slate-300 leading-relaxed">
        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">1. Acceptance of Terms</h2>
          <p>
            By accessing or using the website <strong className="text-white">{siteConfig.domain}</strong> or opting in to receive communications from <strong className="text-white">{siteConfig.name}</strong>, you agree to be bound by these Terms &amp; Conditions and our{' '}
            <Link to="/privacy-policy" className="text-amber-400 hover:text-amber-300 underline">
              Privacy Policy
            </Link>
            . If you do not agree to these terms, please do not use our website or messaging services.
          </p>
        </section>

        <section className="space-y-3 bg-slate-900/80 border border-amber-500/30 rounded-2xl p-6">
          <h2 className="text-xl font-bold text-white">2. SMS Terms</h2>
          <p>
            <strong className="text-white">{siteConfig.name}</strong> offers an SMS text messaging program to share informational updates, intake and admissions follow-ups, appointment or meeting reminders, volunteer coordination, and community outreach communications with individuals who have opted in.
          </p>
          <ul className="list-disc pl-6 space-y-2">
            <li>
              <strong className="text-white">Consent &amp; Opt-In:</strong> By providing your mobile phone number and opting in to {siteConfig.name} SMS communications, you consent to receive text messages from {siteConfig.name} at the number provided. Consent is not a condition of receiving support, services, or making a donation.
            </li>
            <li>
              <strong className="text-white">Message Frequency:</strong> Message frequency varies depending on your interactions, program participation, and communication preferences.
            </li>
            <li>
              <strong className="text-white">Cost Disclosure:</strong> <strong className="text-white">Message and data rates may apply.</strong> Check with your mobile carrier for details about your text and data plan.
            </li>
            <li>
              <strong className="text-white">Opt-Out Instructions:</strong> You can cancel SMS messages at any time by replying <strong className="text-white">STOP</strong> to any message from {siteConfig.name}. After you send &ldquo;STOP,&rdquo; you will receive a confirmation message and no further SMS messages will be sent unless you opt back in.
            </li>
            <li>
              <strong className="text-white">Help &amp; Support:</strong> For help with our SMS program, reply <strong className="text-white">HELP</strong> to any message, email us at{' '}
              <a href={`mailto:${siteConfig.contact.email}`} className="text-amber-400 hover:text-amber-300 underline">
                {siteConfig.contact.email}
              </a>
              , or call{' '}
              <a href={`tel:${siteConfig.contact.phone.replace(/[^0-9]/g, '')}`} className="text-amber-400 hover:text-amber-300 underline">
                {siteConfig.contact.phoneFormatted}
              </a>
              .
            </li>
            <li>
              <strong className="text-white">Carrier Liability:</strong> Mobile carriers are not liable for delayed or undelivered messages.
            </li>
            <li>
              <strong className="text-white">Privacy:</strong> Your privacy is important to us. Please review our{' '}
              <Link to="/privacy-policy" className="text-amber-400 hover:text-amber-300 underline">
                Privacy Policy
              </Link>{' '}
              for full details on how we handle SMS opt-in data and personal information.
            </li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">3. Informational Purpose &amp; Emergency Disclaimer</h2>
          <p>
            Content on {siteConfig.domain} and messages sent by {siteConfig.name} are provided for general informational and community support purposes and do not constitute medical, clinical, mental health, or legal advice. <strong className="text-white">If you are experiencing a medical or mental health emergency, call 911 or call/text 988 immediately.</strong>
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">4. Acceptable Use</h2>
          <p>
            You agree to use our website and communication channels lawfully and respectfully. You may not attempt to disrupt our site, submit false or misleading information, or use automated tools to scrape or abuse our forms or services.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">5. Intellectual Property</h2>
          <p>
            All text, graphics, logos, and materials on {siteConfig.domain} are the property of {siteConfig.name} or its licensors and may not be reproduced for commercial use without prior written permission.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">6. Limitation of Liability &amp; Governing Law</h2>
          <p>
            Our website and SMS services are provided on an &ldquo;as is&rdquo; and &ldquo;as available&rdquo; basis. To the fullest extent permitted by law, {siteConfig.name} is not liable for indirect, incidental, or consequential damages arising from your use of our website or messaging services. These Terms &amp; Conditions are governed by the laws of the State of Ohio.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">7. Changes to These Terms</h2>
          <p>
            {siteConfig.name} may update these Terms &amp; Conditions from time to time. Updated terms will be posted on this page with a revised effective date.
          </p>
        </section>

        <section className="space-y-3 border-t border-slate-800 pt-8">
          <h2 className="text-xl font-bold text-white">8. Contact {siteConfig.name}</h2>
          <ul className="space-y-2 text-sm">
            <li className="flex items-center gap-2.5">
              <MapPin className="w-4 h-4 text-amber-400 shrink-0" />
              <span>{siteConfig.name} · {siteConfig.contact.city}, {siteConfig.contact.state} {siteConfig.contact.zip}</span>
            </li>
            <li className="flex items-center gap-2.5">
              <Mail className="w-4 h-4 text-amber-400 shrink-0" />
              <a href={`mailto:${siteConfig.contact.email}`} className="text-amber-400 hover:text-amber-300">
                {siteConfig.contact.email}
              </a>
            </li>
            <li className="flex items-center gap-2.5">
              <Phone className="w-4 h-4 text-amber-400 shrink-0" />
              <a href={`tel:${siteConfig.contact.phone.replace(/[^0-9]/g, '')}`} className="text-amber-400 hover:text-amber-300">
                {siteConfig.contact.phoneFormatted}
              </a>
            </li>
          </ul>
        </section>
      </div>
    </div>
  );
};
