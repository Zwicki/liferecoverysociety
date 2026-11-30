import React from 'react';
import { Link } from 'react-router-dom';
import { Shield, Mail, Phone, MapPin } from 'lucide-react';
import { SEOHead } from '../components/layout/SEOHead';
import { siteConfig } from '../config/siteConfig';

export const PrivacyPolicyPage: React.FC = () => {
  const effectiveDate = 'November 30, 2026';

  return (
    <div className="bg-slate-950 min-h-screen">
      <SEOHead
        title="Privacy Policy | Life Recovery Society"
        description="Privacy Policy for Life Recovery Society describing what personal and SMS opt-in data we collect, how it is used, and how we protect your privacy."
        canonicalPath="/privacy-policy"
        keywords={['Life Recovery Society privacy policy', 'SMS privacy policy', 'nonprofit privacy policy']}
        breadcrumbs={[
          { name: 'Home', item: '/' },
          { name: 'Privacy Policy', item: '/privacy-policy' },
        ]}
      />

      <section className="border-b border-slate-800 bg-gradient-to-b from-slate-900 to-slate-950">
        <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-16">
          <div className="inline-flex items-center gap-2 text-xs font-semibold tracking-wider text-amber-400 uppercase">
            <Shield className="w-4 h-4" /> Legal &amp; Privacy
          </div>
          <h1 className="mt-3 text-4xl font-extrabold text-white">Privacy Policy</h1>
          <p className="mt-4 text-base text-slate-300 max-w-2xl">
            Effective Date: {effectiveDate} · Registered Organization: <strong className="text-white">{siteConfig.name}</strong>
          </p>
        </div>
      </section>

      <div className="max-w-4xl mx-auto px-4 sm:px-6 lg:px-8 py-12 space-y-10 text-slate-300 leading-relaxed">
        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">1. Introduction</h2>
          <p>
            <strong className="text-white">{siteConfig.name}</strong> (&ldquo;we,&rdquo; &ldquo;our,&rdquo; or &ldquo;us&rdquo;) is a 501(c)(3) nonprofit organization serving Chillicothe and Ross County, Ohio. We are committed to protecting your privacy and handling your personal information with care and transparency. This Privacy Policy explains what information we collect when you visit <strong className="text-white">{siteConfig.domain}</strong>, submit a form, communicate with our team, or opt in to receive SMS text messages from {siteConfig.name}, and how we use and protect that information.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">2. Information We Collect</h2>
          <p>We may collect the following categories of information when you voluntarily provide it or interact with our services:</p>
          <ul className="list-disc pl-6 space-y-2">
            <li><strong className="text-white">Contact Information:</strong> Your name, email address, phone number, and mailing address when you submit a contact, referral, admissions inquiry, volunteer, or partner form.</li>
            <li><strong className="text-white">SMS Opt-In &amp; Messaging Information:</strong> Your mobile phone number, opt-in consent status, and message communication history when you choose to receive text messages from {siteConfig.name}.</li>
            <li><strong className="text-white">Inquiry &amp; Support Details:</strong> Information you voluntarily share in messages or requests related to recovery housing, community outreach, donations, or partnerships.</li>
            <li><strong className="text-white">Basic Website Usage Data:</strong> Non-identifying technical information such as browser type, pages visited, and general site traffic analytics used to improve website reliability and accessibility.</li>
          </ul>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">3. How We Use Your Information</h2>
          <p>{siteConfig.name} uses the information we collect solely to carry out our nonprofit mission and communicate with you, including to:</p>
          <ul className="list-disc pl-6 space-y-2">
            <li>Respond to your inquiries, admissions questions, referrals, and requests for support.</li>
            <li>Send informational, scheduling, appointment, check-in, volunteer, or community outreach SMS messages to individuals who have explicitly opted in.</li>
            <li>Coordinate partnerships, donations, and community programs in Ross County and surrounding areas.</li>
            <li>Maintain the safety, security, and operation of our website and communication systems.</li>
            <li>Comply with applicable federal, state, and local laws and nonprofit reporting obligations.</li>
          </ul>
        </section>

        <section className="space-y-3 bg-slate-900/80 border border-amber-500/30 rounded-2xl p-6">
          <h2 className="text-xl font-bold text-white">4. SMS Privacy &amp; No Third-Party Marketing Sharing</h2>
          <p className="text-white font-semibold">
            We do not sell or share your SMS opt-in data or personal information with third parties for marketing purposes.
          </p>
          <p>
            No mobile information, SMS opt-in data, or consent records collected by {siteConfig.name} will be shared with, sold to, or rented to third parties or affiliates for marketing or promotional purposes. Information may only be shared with trusted service providers (such as our SMS delivery platform) strictly as necessary to deliver the messages you requested, or when required by law.
          </p>
          <p>
            You may opt out of receiving SMS messages from {siteConfig.name} at any time by replying <strong className="text-white">STOP</strong> to any text message. For assistance, reply <strong className="text-white">HELP</strong> or contact us using the information below.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">5. Data Security &amp; Retention</h2>
          <p>
            {siteConfig.name} implements reasonable administrative, technical, and physical safeguards to protect personal information against unauthorized access, disclosure, alteration, or destruction. We retain personal information only for as long as necessary to fulfill the purposes described in this Privacy Policy or as required by applicable law.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">6. Your Choices &amp; Rights</h2>
          <p>
            You may request access to, correction of, or deletion of your personal information held by {siteConfig.name} by contacting us directly. You may also opt out of SMS messages at any time by replying <strong className="text-white">STOP</strong>.
          </p>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-bold text-white">7. Updates to This Policy</h2>
          <p>
            We may update this Privacy Policy from time to time to reflect changes in our practices or legal requirements. Any updates will be posted on this page with an updated effective date.
          </p>
        </section>

        <section className="space-y-3 border-t border-slate-800 pt-8">
          <h2 className="text-xl font-bold text-white">8. Contact {siteConfig.name}</h2>
          <p>If you have any questions about this Privacy Policy or how your data is handled, please contact us:</p>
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
          <p className="text-xs text-slate-500 pt-4">
            See also our <Link to="/terms-and-conditions" className="text-amber-400 hover:text-amber-300 underline">Terms &amp; Conditions</Link>.
          </p>
        </section>
      </div>
    </div>
  );
};
