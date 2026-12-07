"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Menu,
  Search,
  X,
} from "lucide-react";

const tabs = [
  {
    title: "Get answers grounded in your business.",
    text: "Most AI gives you generic answers. Breeze Assistant pulls from your CRM data, customer records, and HubSpot's knowledge base, so every answer is tailored to your role, your priorities, and what you're working on right now.",
    video: "/sites/hubspot/tab-answer.webm",
  },
  {
    title: "Build agents and workflows for your playbook.",
    text: "Turn your repetitive work into agents and workflows that run on their own. Describe what you need in plain language, and Breeze Assistant builds it from your CRM data and processes.",
    video: "/sites/hubspot/tab-build.webm",
  },
  {
    title: "Create artifacts built around your work.",
    text: "Breeze Assistant helps create artifacts like personalized proposals, reports, and pages from your CRM data and customer context, so what you create is purpose-built for the person on the other side.",
    video: "/sites/hubspot/tab-create.webm",
  },
];

const faqs = [
  ["What is Breeze Assistant?", "Breeze Assistant is HubSpot's conversational AI companion and go-to-market expert that helps marketing, sales, and service teams get answers, create content, and build agents — all from inside HubSpot. It works directly from your CRM data, customer records, and HubSpot's knowledge base."],
  ["How much does Breeze Assistant cost?", "Breeze Assistant is included with HubSpot subscriptions at no additional cost."],
  ["What can Breeze Assistant do?", "Breeze Assistant helps you work faster across every part of HubSpot. You can ask questions grounded in your CRM data, draft emails, proposals, and reports, prep for customer meetings, build AI agents and automated workflows, and analyze your sales pipeline."],
  ["What are Agent Hub and agent builder?", "Agent Hub is HubSpot's home for every agent running your go-to-market. Agent builder is where you build, manage, and customize agents for your business needs."],
  ["How does Breeze Assistant interact with my data?", "Breeze Assistant follows HubSpot's strict data security and privacy standards. Your business data is protected with enterprise-grade security, and you control how it is used."],
  ["Can you use Breeze Assistant on HubSpot's mobile app?", "Yes. Breeze Assistant is available on the HubSpot mobile app for iOS and Android."],
];

export function BreezePage() {
  const [activeTab, setActiveTab] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(null);
  const [menuOpen, setMenuOpen] = useState(false);
  const [customerOffset, setCustomerOffset] = useState(0);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setActiveTab((value) => (value + 1) % tabs.length);
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  return (
    <main className="hubspot-page">
      <div className="hs-promo">
        <span>Not sure AI pays off? Hear from small business leaders on the AI agents and workflows they kept, killed, and scaled. Live December 16.</span>
        <a href="https://offers.hubspot.com/smb-leaders-on-ai-breeze-customer-panel">Register now</a>
      </div>

      <header className="hs-header">
        <div className="hs-utility">
          <div className="hs-shell hs-utility-inner">
            <nav aria-label="Utility navigation">
              <a href="https://www.hubspot.com/">English</a>
              <a href="https://www.hubspot.com/contact-sales">Sales: <span>1-888-482-7768</span></a>
              <a href="https://www.hubspot.com/contact-sales">Contact Sales</a>
            </nav>
            <div><a href="https://app.hubspot.com/login">Log in</a><a href="https://www.hubspot.com/">HubSpot Customer Platform</a></div>
          </div>
        </div>
        <div className="hs-mainnav">
          <div className="hs-shell hs-mainnav-inner">
            <Link className="hs-logo" href="/" aria-label="HubSpot home">
              <span className="hs-logo-mark" aria-hidden="true"><i /><i /><i /><i /></span>
              <b>HubSpot</b>
            </Link>
            <nav className="hs-desktop-links" aria-label="Primary navigation">
              <a href="https://www.hubspot.com/products">Platform <ChevronDown size={14} /></a>
              <a href="https://www.hubspot.com/pricing">Pricing</a>
              <a href="https://www.hubspot.com/solutions">Solutions <ChevronDown size={14} /></a>
              <a href="https://www.hubspot.com/resources">Resources <ChevronDown size={14} /></a>
            </nav>
            <div className="hs-nav-actions">
              <Search size={20} />
              <a className="hs-getstarted" href="https://app.hubspot.com/signup-hubspot/crm">Get started free</a>
            </div>
            <button className="hs-menu-button" type="button" aria-label="Open menu" onClick={() => setMenuOpen(true)}>
              <Menu size={24} />
            </button>
          </div>
        </div>
        {menuOpen && (
          <div className="hs-mobile-menu">
            <div className="hs-mobile-menu-top">
              <Link className="hs-logo" href="/"><span className="hs-logo-mark" aria-hidden="true"><i /><i /><i /><i /></span><b>HubSpot</b></Link>
              <button type="button" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X size={24} /></button>
            </div>
            {["Platform", "Pricing", "Solutions", "Resources", "Search"].map((item) => <a key={item} href="#">{item}<ChevronRight size={18} /></a>)}
            <a className="hs-mobile-cta" href="https://app.hubspot.com/signup-hubspot/crm">Get started free</a>
          </div>
        )}
        <div className="hs-breadcrumbs hs-shell">
          <ChevronRight size={13} /><a href="https://www.hubspot.com/products/artificial-intelligence">Agent Hub</a>
          <ChevronRight size={13} /><span>Breeze Assistant</span>
        </div>
      </header>

      <section className="hs-hero">
        <div className="hs-shell hs-hero-inner">
          <div className="hs-hero-copy">
            <p className="hs-micro">BREEZE ASSISTANT</p>
            <h1>Ask. Build. Create. All in HubSpot.</h1>
            <p className="hs-hero-description">Breeze Assistant knows your business and puts that context to work — always on, always relevant, and built into every part of HubSpot.</p>
            <a className="hs-button hs-button-primary" href="https://app.hubspot.com/signup-hubspot/crm">Get started free</a>
          </div>
          <div className="hs-hero-media">
            <div className="hs-hero-visual" aria-label="Breeze Assistant interface preview">
              <div className="hs-visual-window">
                <div className="hs-visual-sidebar"><b>HubSpot</b><i /><i /><i /><i /></div>
                <div className="hs-visual-content">
                  <div className="hs-visual-top"><b>Ask Breeze</b><span /></div>
                  <div className="hs-visual-question">Help me prep for my next meeting</div>
                  <div className="hs-visual-answer"><b>Meeting prep for Acme</b><span /><span /><span /></div>
                </div>
              </div>
              <div className="hs-visual-float hs-visual-float-left"><b>Meeting prep</b><span /><span /><span /></div>
              <div className="hs-visual-float hs-visual-float-right"><b>Next steps</b><span /><span /></div>
            </div>
          </div>
        </div>
      </section>

      <section className="hs-stats">
        <div className="hs-shell hs-stats-inner">
          <h2>More deals, leads, and ticket resolutions.</h2>
          <div className="hs-stat-grid">
            <div><strong>2.7x</strong><p>more deals closed on average with Breeze Assistant</p></div>
            <div><strong>4x</strong><p>more leads created on average with Breeze Assistant</p></div>
            <div><strong>31%</strong><p>more tickets closed per service seat, per month on average</p></div>
          </div>
        </div>
      </section>

      <section className="hs-tabs-section">
        <div className="hs-shell hs-tabs-layout">
          <div className="hs-tabs-media">
            {tabs.map((tab, index) => (
              <div
                key={tab.title}
                className={activeTab === index ? "hs-tab-visual active" : "hs-tab-visual"}
              >
                <div className="hs-tab-window">
                  <div className="hs-tab-sidebar"><b>HubSpot</b><i /><i /><i /></div>
                  <div className="hs-tab-content">
                    {index === 0 && <><p>Good morning, Sarah</p><div className="hs-tab-prompt">What should I prioritize today?</div><div className="hs-tab-card"><b>Here&apos;s what needs your attention</b><span /><span /><span /></div></>}
                    {index === 1 && <><p>Build an agent</p><div className="hs-agent-flow"><span>Start</span><i /><span>CRM data</span><i /><span>Send follow-up</span></div><div className="hs-tab-card"><b>Lead follow-up agent</b><span /><span /></div></>}
                    {index === 2 && <><p>Create from CRM data</p><div className="hs-artifact-preview"><b>Q4 Campaign Report</b><div><i /><i /><i /></div><span /><span /></div></>}
                  </div>
                </div>
              </div>
            ))}
          </div>
          <div className="hs-tabs-copy">
            <h2>The easier way to get work done.</h2>
            <div className="hs-accordion-tabs">
              {tabs.map((tab, index) => (
                <div className={activeTab === index ? "hs-tab active" : "hs-tab"} key={tab.title}>
                  {activeTab === index && <span className="hs-tab-progress" />}
                  <button type="button" aria-expanded={activeTab === index} onClick={() => setActiveTab(index)}>
                    <span>{activeTab === index ? "−" : "+"}</span>{tab.title}
                  </button>
                  {activeTab === index && <p>{tab.text}</p>}
                </div>
              ))}
            </div>
          </div>
        </div>
      </section>

      <section className="hs-logos">
        <div className="hs-shell">
          <h3>TRUSTED BY 306,000 CUSTOMERS WORLDWIDE</h3>
          <div className="hs-logo-row">
            <span className="logo-g2">G2</span><b>WeightWatchers</b><b className="marine">MARINEMAX</b><b className="monday">monday<span>com</span></b><b className="klarna">klarna.</b><b className="reddit">reddit</b>
          </div>
        </div>
      </section>

      <section className="hs-demo">
        <div className="hs-shell">
          <h2>See Breeze Assistant in action.</h2>
          <div className="hs-demo-frame">
            <div className="hs-demo-chrome">
              <div className="hs-demo-dots"><i /><i /><i /></div>
              <span>Breeze Assistant</span>
            </div>
            <div className="hs-demo-body">
              <div className="hs-demo-sidebar">
                <b>HubSpot</b><span /><span /><span /><span />
              </div>
              <div className="hs-demo-chat">
                <p>Good morning, Sarah</p>
                <div className="hs-demo-prompt">What should I prioritize today?</div>
                <div className="hs-demo-response">
                  <b>Here&apos;s what needs your attention</b>
                  <div><i /> 3 high-priority deals</div>
                  <div><i /> 5 meetings this week</div>
                  <div><i /> 12 leads ready for follow-up</div>
                </div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="hs-stories">
        <div className="hs-shell">
          <div className="hs-section-heading"><h2>How real teams use Breeze Assistant.</h2><a href="https://www.hubspot.com/products/artificial-intelligence/case-studies">Explore more customer stories.</a></div>
          <div className="hs-story-controls"><button type="button" aria-label="Previous customer story" onClick={() => setCustomerOffset(0)}><ChevronLeft size={18} /></button><button type="button" aria-label="Next customer story" onClick={() => setCustomerOffset(1)}><ChevronRight size={18} /></button></div>
          <div className="hs-story-track" style={{ transform: `translateX(-${customerOffset * 52}%)` }}>
            {[
              ["customer-1.webp", "Enterprise", "Clair Global gets new hires up to speed on AI, faster.", "Clair Global"],
              ["customer-2.webp", "Mid-market", "Mercantile Bank gets better campaign distribution.", "Mercantile Bank"],
              ["customer-3.webp", "Mid-market", "Agilence Inc. builds a campaign in one-eighth of the time.", "Agilence"],
            ].map(([image, badge, title, brand]) => (
              <article key={title}>
                <div className="hs-story-image"><img src={`/sites/hubspot/${image}`} alt="" /><span>{badge}</span></div>
                <div className="hs-story-copy"><b>{brand}</b><h3>{title}</h3><p>“Breeze Assistant helps our team work from context instead of starting from scratch.”</p></div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="hs-trust">
        <div className="hs-shell hs-trust-layout">
          <div><h2>AI that&apos;s easy to use and easy to trust.</h2><p>HubSpot&apos;s AI runs on a secure infrastructure, giving you full visibility into how your data is used and the controls to manage it.</p></div>
          <div className="hs-trust-items">
            {[
              ["icon-box-2.svg", "You control what AI can access.", "Third-party AI providers are contractually prohibited from training their models on your data — and you can control what they have access to."],
              ["icon-box-3.svg", "No surprises. Full transparency.", "HubSpot publishes model cards that explain how its AI features work, what data they use, and what safeguards are in place."],
              ["icon-box-1.svg", "Built on enterprise-grade security.", "Your data is protected wherever it lives, with encryption, logging, monitoring, and independent security audits."],
            ].map(([icon, title, text]) => (
              <div key={title}><img src={`/sites/hubspot/${icon}`} alt="" /><div><h3>{title}</h3><p>{text}</p></div></div>
            ))}
          </div>
        </div>
      </section>

      <section className="hs-usecases">
        <div className="hs-shell">
          <div className="hs-section-heading"><h2>More ways to get work done with Breeze Assistant.</h2><a href="https://www.hubspot.com/products/artificial-intelligence/use-cases">See use cases.</a></div>
          <div className="hs-card-grid">
            {[
              ["card-1.webp", "Prep for and follow up on meetings.", "Walk into every customer meeting ready. Breeze Assistant pulls complete account history and generates talking points."],
              ["card-2.webp", "Send personalized sales outreach.", "Send messages that feel personal. Breeze Assistant analyzes your CRM data and customer history to help craft relevant outreach."],
              ["card-3.webp", "Analyze and forecast sales pipeline.", "Your pipeline has the answers you need. Breeze Assistant surfaces deal patterns across your CRM."],
            ].map(([image, title, text]) => (
              <article key={title}><img src={`/sites/hubspot/${image}`} alt="" /><div><h3>{title}</h3><p>{text}</p><a href="https://www.hubspot.com/products/artificial-intelligence/use-cases">Read the use case page</a></div></article>
            ))}
          </div>
        </div>
      </section>

      <section className="hs-more">
        <div className="hs-shell">
          <h2>Get even more out of HubSpot.</h2>
          <p>HubSpot&apos;s AI runs on your CRM data, so every tool works better together.</p>
          <div className="hs-more-grid">
            {[
              ["agent-hub.svg", "Agent Hub", "See every AI agent running across your business and manage them in one place."],
              ["custom-agent.png", "Agent builder", "Build AI agents from scratch using your own playbook and CRM data, without code."],
              ["content-remix.png", "Marketing studio", "Plan campaigns, create content, and act on insights, all in one workspace."],
              ["prospecting.png", "Prospecting agent", "Monitor buying signals, source the right contacts, and send personalized outreach."],
            ].map(([icon, title, text]) => (
              <article key={title}><img src={`/sites/hubspot/${icon}`} alt="" /><h3>{title}</h3><p>{text}</p><a href="https://www.hubspot.com/products/artificial-intelligence">See more</a></article>
            ))}
          </div>
        </div>
      </section>

      <section className="hs-faq">
        <div className="hs-shell">
          <h2>Frequently asked questions</h2>
          <p>Get answers to frequently asked questions about HubSpot&apos;s Breeze Assistant.</p>
          <div className="hs-faq-list">
            {faqs.map(([question, answer], index) => (
              <div key={question} className={openFaq === index ? "open" : ""}>
                <button type="button" aria-expanded={openFaq === index} onClick={() => setOpenFaq(openFaq === index ? null : index)}><ChevronDown size={18} /><span>{question}</span></button>
                {openFaq === index && <p>{answer}</p>}
              </div>
            ))}
          </div>
        </div>
      </section>

      <section className="hs-bottom">
        <div className="hs-shell hs-bottom-inner">
          <div><h2>Get the AI assistant that knows your business.</h2><p>Breeze Assistant is included with every HubSpot subscription. Try it for free today.</p><a className="hs-button hs-button-primary" href="https://app.hubspot.com/signup-hubspot/crm">Get started free</a></div>
          <img src="/sites/hubspot/bottom-cta.png" alt="" />
        </div>
      </section>

      <footer className="hs-footer">
        <div className="hs-shell hs-footer-grid">
          <div><h3>Popular Features</h3><a>Free Meeting Scheduler</a><a>Social Media Tools</a><a>Email Tracking</a><a>Sales Email Templates</a></div>
          <div><h3>Free Tools</h3><a>AI Generator</a><a>Website Grader</a><a>Invoice Template</a><a>Blog Ideas Generator</a></div>
          <div><h3>Company</h3><a>About Us</a><a>Careers</a><a>Contact Us</a><a>Newsroom</a></div>
          <div><h3>Customers</h3><a>Customer Support</a><a>Join a Local User Group</a><a>Partner Programs</a><a>Developers</a></div>
        </div>
        <div className="hs-shell hs-footer-bottom"><div className="hs-socials"><span>f</span><span>in</span><span>ig</span><span>yt</span><span>x</span><span>tiktok</span></div><div>Copyright © 2026 HubSpot, Inc.</div></div>
      </footer>
    </main>
  );
}
