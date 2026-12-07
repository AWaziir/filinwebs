import { ArrowLeft, CheckCircle2, Send } from 'lucide-react';
import { FormEvent, useEffect, useState } from 'react';
import { applyPageSeo } from '../lib/seo';
import type { StaticPageSlug } from '../types/netflix';
import { AdPlacement } from './AdPlacement';

interface EditorialInfoPageProps {
  page: StaticPageSlug;
  onNavigateHome: () => void;
}

const PAGE_COPY: Record<
  StaticPageSlug,
  { title: string; subtitle: string; sections: Array<{ heading: string; body: string }> }
> = {
  about: {
    title: 'About CinePulse Weekly',
    subtitle: 'Independent Streaming Editorial, Charts & Release Journalism',
    sections: [
      {
        heading: 'Our Editorial Mission',
        body: 'CinePulse Weekly is an independent streaming publication dedicated to helping readers worldwide discover what is new, trending, and arriving next on Netflix. Every week, we combine official global and regional viewership charts with long-form film and television guides, verified official trailers, cast dossiers, and community discussions.',
      },
      {
        heading: 'How Our Live Catalog Updates Work',
        body: 'Our newsroom and catalog engine continuously queries live public sources—including Netflix Tudum Global and country Top 10 datasets, live entertainment press feeds, TVMaze series metadata, Wikipedia filmography records, and YouTube trailer feeds—to keep weekly charts, premiere countdowns, and editorial dispatches up to date without manual intervention.',
      },
      {
        heading: 'Editorial Independence & Attribution',
        body: 'CinePulse Weekly is an independent editorial publication and is not affiliated with, endorsed by, or sponsored by Netflix, Inc. All title trademarks, posters, and official trailers belong to their respective copyright holders and are embedded or cited with attribution.',
      },
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    subtitle: 'How CinePulse Weekly handles accounts, watchlists, cookies, and display advertising',
    sections: [
      {
        heading: 'Information We Collect',
        body: 'When you browse CinePulse Weekly without signing in, no personal account data is required. If you choose to sign in with Google to save titles to your personal watchlist or participate in the community forums, we store only your authenticated user identifier, display name, profile avatar URL, preferred regional edition, watchlist items, and forum contributions in Cloud Firestore.',
      },
      {
        heading: 'Advertising, Third-Party Cookies & Google AdSense',
        body: 'To support free independent journalism and keep CinePulse Weekly accessible worldwide, pages may display third-party advertisements served by Google AdSense and its certified partners. Third-party vendors, including Google, use cookies to serve ads based on a visitor’s prior visits to this website or other websites on the internet. Users can opt out of personalized advertising at any time by visiting Google Ads Settings (https://adssettings.google.com) or AboutAds (https://www.aboutads.info).',
      },
      {
        heading: 'Data Retention, Consent & Deletion',
        body: 'You may remove individual items from your watchlist, delete forum threads you authored, or sign out and stop using authenticated features at any time. Visitors in the EEA, UK, and California retain full rights to access, export, or request deletion of stored account preferences via our Contact page.',
      },
    ],
  },
  terms: {
    title: 'Terms of Use',
    subtitle: 'Guidelines for using CinePulse Weekly editorial pages and community forums',
    sections: [
      {
        heading: 'Editorial & Informational Purpose',
        body: 'All release dates, premiere countdowns, runtime figures, viewership metrics, and ratings published on CinePulse Weekly are compiled for informational and editorial discovery purposes. Streaming availability and regional schedules can change by territory at a distributor’s discretion.',
      },
      {
        heading: 'Community Forum Conduct',
        body: 'Members participating in CinePulse Weekly discussion threads agree to mark plot spoilers clearly using the spoiler toggle, treat fellow readers respectfully, and refrain from posting spam, unauthorized promotional links, or abusive material.',
      },
      {
        heading: 'Intellectual Property',
        body: 'Original editorial guides, summaries, and site design on CinePulse Weekly are protected editorial works. Embedded YouTube trailers and referenced press reports remain the property of their respective studios and publishers.',
      },
    ],
  },
  contact: {
    title: 'Contact & Editorial Desk',
    subtitle: 'Release corrections, press tips, privacy requests, and advertising inquiries',
    sections: [
      {
        heading: 'Editorial Corrections & Press Tips',
        body: 'Notice a changed premiere date, regional Top 10 update, or missing trailer? Submit a message directly below so our editorial desk can verify and update the guide.',
      },
      {
        heading: 'Advertising & Publisher Support',
        body: 'CinePulse Weekly supports standard IAB display placements (responsive leaderboards, in-article editorial units, and sticky sidebars) across our homepage, news dispatches, and individual movie and TV series guides.',
      },
    ],
  },
};

export function EditorialInfoPage({ page, onNavigateHome }: EditorialInfoPageProps) {
  const copy = PAGE_COPY[page];
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [topic, setTopic] = useState('Editorial Correction');
  const [message, setMessage] = useState('');
  const [submitted, setSubmitted] = useState(false);

  useEffect(() => {
    setSubmitted(false);
    applyPageSeo({
      title: `${copy.title} | CinePulse Weekly`,
      description: copy.subtitle,
      path: `/${page}`,
      type: 'website',
      jsonLd: {
        '@context': 'https://schema.org',
        '@type': 'WebPage',
        name: copy.title,
        description: copy.subtitle,
      },
    });
  }, [copy.title, copy.subtitle, page]);

  function handleSubmit(e: FormEvent) {
    e.preventDefault();
    if (!name.trim() || !email.trim() || !message.trim()) return;
    setSubmitted(true);
    setName('');
    setEmail('');
    setMessage('');
  }

  return (
    <article className="py-10 sm:py-14 max-w-4xl">
      <button
        type="button"
        onClick={onNavigateHome}
        className="inline-flex items-center gap-2 text-xs font-medium text-[#a19d94] hover:text-[#f4f1ea] mb-8 py-1"
      >
        <ArrowLeft className="w-4 h-4" />
        Back to CinePulse Weekly
      </button>

      <header className="pb-8 border-b border-[#f4f1ea]/10 mb-8">
        <p className="text-xs uppercase tracking-widest text-[#a19d94] mb-2">
          Publisher Information
        </p>
        <h1 className="font-editorial text-3xl sm:text-5xl font-semibold text-[#f4f1ea] mb-3 text-balance">
          {copy.title}
        </h1>
        <p className="text-base sm:text-lg text-[#a19d94]">{copy.subtitle}</p>
      </header>

      <div className="space-y-8">
        {copy.sections.map((sec) => (
          <section key={sec.heading} className="space-y-3">
            <h2 className="font-editorial text-2xl font-semibold text-[#f4f1ea]">
              {sec.heading}
            </h2>
            <p className="text-[15px] sm:text-base text-[#a19d94] leading-[1.75] max-w-[70ch]">
              {sec.body}
            </p>
          </section>
        ))}

        {page === 'contact' ? (
          <section className="pt-6 border-t border-[#f4f1ea]/10">
            <h2 className="font-editorial text-2xl font-semibold text-[#f4f1ea] mb-4">
              Send a Message to the Editorial Desk
            </h2>

            {submitted ? (
              <div className="p-6 bg-[#121216] border border-[#f4f1ea]/15 rounded-lg flex items-start gap-3">
                <CheckCircle2 className="w-5 h-5 text-emerald-400 shrink-0 mt-0.5" />
                <div>
                  <p className="text-sm font-medium text-[#f4f1ea]">
                    Message Received
                  </p>
                  <p className="text-xs text-[#a19d94] mt-1">
                    Thank you for contacting CinePulse Weekly. Our editorial desk reviews submissions within 1–2 business days.
                  </p>
                </div>
              </div>
            ) : (
              <form
                onSubmit={handleSubmit}
                className="p-5 sm:p-6 bg-[#121216] border border-[#f4f1ea]/10 rounded-lg space-y-4 max-w-2xl"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="contact-name" className="block text-xs text-[#a19d94] mb-1.5">
                      Your Name
                    </label>
                    <input
                      id="contact-name"
                      type="text"
                      required
                      value={name}
                      onChange={(e) => setName(e.target.value)}
                      placeholder="Reader or publisher name"
                      className="w-full px-3 py-2.5 bg-[#18181d] border border-[#f4f1ea]/15 rounded-md text-sm text-[#f4f1ea] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e50914]"
                    />
                  </div>
                  <div>
                    <label htmlFor="contact-email" className="block text-xs text-[#a19d94] mb-1.5">
                      Reply Email
                    </label>
                    <input
                      id="contact-email"
                      type="email"
                      required
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="you@domain.com"
                      className="w-full px-3 py-2.5 bg-[#18181d] border border-[#f4f1ea]/15 rounded-md text-sm text-[#f4f1ea] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e50914]"
                    />
                  </div>
                </div>

                <div>
                  <label htmlFor="contact-topic" className="block text-xs text-[#a19d94] mb-1.5">
                    Inquiry Topic
                  </label>
                  <select
                    id="contact-topic"
                    value={topic}
                    onChange={(e) => setTopic(e.target.value)}
                    className="w-full px-3 py-2.5 bg-[#18181d] border border-[#f4f1ea]/15 rounded-md text-sm text-[#f4f1ea]"
                  >
                    <option value="Editorial Correction">Editorial Correction or Release Update</option>
                    <option value="Advertising & Sponsorship">Advertising & Sponsorship Inquiry</option>
                    <option value="Privacy & Data Request">Privacy & Data Request</option>
                    <option value="General Feedback">General Reader Feedback</option>
                  </select>
                </div>

                <div>
                  <label htmlFor="contact-message" className="block text-xs text-[#a19d94] mb-1.5">
                    Message
                  </label>
                  <textarea
                    id="contact-message"
                    required
                    rows={4}
                    value={message}
                    onChange={(e) => setMessage(e.target.value)}
                    placeholder="Share details, title name, or inquiry..."
                    className="w-full px-3 py-2.5 bg-[#18181d] border border-[#f4f1ea]/15 rounded-md text-sm text-[#f4f1ea] focus:outline-none focus-visible:ring-2 focus-visible:ring-[#e50914]"
                  />
                </div>

                <button
                  type="submit"
                  className="inline-flex items-center gap-2 px-5 py-2.5 bg-[#e50914] hover:bg-[#c81e1e] text-white text-sm font-medium rounded-md transition-colors"
                >
                  <Send className="w-4 h-4" />
                  Submit Inquiry
                </button>
              </form>
            )}
          </section>
        ) : null}
      </div>

      <AdPlacement variant="leaderboard" className="mt-10" />
    </article>
  );
}
