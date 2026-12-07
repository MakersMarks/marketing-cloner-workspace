"use client";

import { useState } from "react";
import { ArrowRight, ChevronDown, Menu, X } from "lucide-react";
import Link from "next/link";

const heroPoster = "/sites/jasper/6adb821d7fc33708464bd3bc_jasper-home-hero-poster-p-2000.webp";
const mobileHeroPoster = "/sites/jasper/6adb9af0fae09e889fa38560_jasper-home-hero-poster-mobile-p-800.webp";

const logoNames = [
  "HH Global",
  "Sanofi",
  "Kelly",
  "iHeartMedia",
  "Hitachi",
  "Bona",
  "AAA",
  "Prudential",
  "HarperCollins",
  "Cushman & Wakefield",
  "Ulta Beauty",
];

const faqs = [
  {
    question: "How is Jasper different from ChatGPT, Claude, or Gemini?",
    answer: "ChatGPT, Claude, and Gemini are general-purpose AI models with no built-in knowledge of your brand. Jasper is built specifically for enterprise marketing, with the context, controls, workflows, and governance teams need to produce on-brand work at scale.",
  },
  {
    question: "Can Jasper keep brand voice consistent?",
    answer: "Yes. Jasper uses your approved brand context, guidelines, knowledge, and examples to keep outputs consistent across channels, markets, and teams.",
  },
  {
    question: "Does Jasper have agents built for specific marketing tasks?",
    answer: "Jasper has purpose-built agents for repeatable marketing work, including campaign support, content operations, SEO, personalization, and performance analysis.",
  },
  {
    question: "Is Jasper a chatbot?",
    answer: "Jasper is an AI operating system for marketing. It combines a conversational interface with agents, shared context, integrations, governance, and measurable workflows.",
  },
  {
    question: "Is Jasper multimodal?",
    answer: "Yes. Jasper supports text and visual workflows, helping marketing teams create and adapt content across formats.",
  },
  {
    question: "Is Jasper an AI content platform?",
    answer: "Jasper is more than a content platform. It gives marketing teams an end-to-end system for strategy, creation, localization, distribution, measurement, and governance.",
  },
];

export function JasperPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  return (
    <main className="site">
      <div className="announcement">
        <span>Webinar Dec. 3: How AI is changing enterprise marketing operating models</span>
        <a href="https://www.jasper.ai/resources" target="_blank" rel="noreferrer" aria-label="Learn more about the webinar">
          <ArrowRight size={14} />
        </a>
      </div>

      <header className="nav">
        <Link className="brand" href="/" aria-label="Jasper home">
          <span className="brand-mark">Jasper</span>
        </Link>
        <nav className="desktop-nav" aria-label="Primary navigation">
          <a href="#platform">Platform <ChevronDown size={13} /></a>
          <a href="#solutions">Solutions <ChevronDown size={13} /></a>
          <a href="#resources">Resources <ChevronDown size={13} /></a>
          <a href="https://www.jasper.ai/company" target="_blank" rel="noreferrer">Company <ChevronDown size={13} /></a>
          <a href="https://www.jasper.ai/pricing" target="_blank" rel="noreferrer">Pricing</a>
        </nav>
        <div className="nav-actions">
          <a className="login" href="https://app.jasper.ai" target="_blank" rel="noreferrer">Login</a>
          <a className="button small" href="https://www.jasper.ai/demo" target="_blank" rel="noreferrer">Get a Demo</a>
          <a className="button small outline" href="https://app.jasper.ai" target="_blank" rel="noreferrer">Start Free Trial</a>
        </div>
        <button className="menu-button" type="button" aria-label={menuOpen ? "Close menu" : "Open menu"} aria-expanded={menuOpen} onClick={() => setMenuOpen((value) => !value)}>
          {menuOpen ? <X /> : <Menu />}
        </button>
      </header>

      {menuOpen && (
        <div className="mobile-menu">
          <a href="#platform" onClick={() => setMenuOpen(false)}>Platform</a>
          <a href="#solutions" onClick={() => setMenuOpen(false)}>Solutions</a>
          <a href="#resources" onClick={() => setMenuOpen(false)}>Resources</a>
          <a href="https://www.jasper.ai/company" target="_blank" rel="noreferrer">Company</a>
          <a href="https://www.jasper.ai/pricing" target="_blank" rel="noreferrer">Pricing</a>
          <a className="button" href="https://www.jasper.ai/demo" target="_blank" rel="noreferrer">Get a Demo</a>
          <a className="button outline" href="https://app.jasper.ai" target="_blank" rel="noreferrer">Start Free Trial</a>
        </div>
      )}

      <section className="hero">
        <div className="hero-copy">
          <h1>Applied AI for Enterprise Marketing</h1>
          <p>Grow your brand&apos;s visibility. Scale your team&apos;s impact. Keep every move on brand.</p>
          <div className="hero-actions">
            <a className="button" href="https://www.jasper.ai/demo" target="_blank" rel="noreferrer">Get a Demo</a>
            <a className="button outline" href="https://app.jasper.ai" target="_blank" rel="noreferrer">Start Free Trial</a>
          </div>
        </div>
        <picture className="hero-art">
          <source media="(max-width: 767px)" srcSet={mobileHeroPoster} />
          <img src={heroPoster} alt="Jasper AI marketing platform interface" />
        </picture>
      </section>

      <section className="trust">
        <p>World-class marketing teams trust Jasper</p>
        <div className="logo-row">
          {logoNames.map((name) => (
            <span key={name}>{name}</span>
          ))}
        </div>
      </section>

      <section className="platform section" id="platform">
        <div className="container">
          <div className="section-heading">
            <span className="eyebrow">The Jasper Platform</span>
            <h2>Put AI to work across your marketing organization</h2>
            <p>Jasper combines forward-deployed experts, context, governance and agents in one system so that every message you put into the market builds your brand.</p>
          </div>
          <div className="platform-grid">
            {[
              ["Strategy", "Turn AI search visibility into action and results"],
              ["Context", "Ground every campaign in approved brand knowledge"],
              ["Agents", "Deploy repeatable, goal-driven marketing workflows"],
              ["Integrations & MCP", "Connect your tools, systems, and data"],
            ].map(([title, text], index) => (
              <article className="platform-card" key={title}>
                <span className="card-number">0{index + 1}</span>
                <h3>{title}</h3>
                <p>{text}</p>
                <div className="card-visual"><div className={["visual-a", "visual-b", "visual-c", "visual-d"][index]} /></div>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="why section">
        <div className="container">
          <div className="section-heading narrow">
            <span className="eyebrow">Why Jasper</span>
            <h2>You&apos;re using AI but the needle isn&apos;t moving</h2>
            <p>Using AI for individual tasks only gets you so far. Jasper helps you turn isolated wins into repeatable workflows that drive results across your marketing organization.</p>
          </div>
          <div className="why-grid">
            <article className="why-card tall">
              <h3>Start with the work, not the software</h3>
              <img src="/sites/jasper/6ada61808b3c366a948d06c0_jasper-why-geo-2x-p-1080.webp" alt="" />
            </article>
            <article className="why-card">
              <h3>Get campaigns to market faster</h3>
              <img src="/sites/jasper/6ada618072508e5625c99fa3_jasper-why-agents-2x-p-1080.webp" alt="" />
            </article>
            <article className="why-card">
              <h3>Data, integrations and MCP complete the loop</h3>
              <img src="/sites/jasper/6ada618172508e5625c9a040_jasper-why-api-2x-p-1080.webp" alt="" />
            </article>
            <article className="why-card wide">
              <h3>Enterprise control for every workflow</h3>
              <img src="/sites/jasper/6ada618172508e5625c99fff_jasper-why-grid-2x-p-1080.webp" alt="" />
            </article>
          </div>
        </div>
      </section>

      <section className="proof section">
        <div className="container proof-layout">
          <div className="proof-copy">
            <span className="eyebrow">Proven strategies, real results</span>
            <h2>10,000+ hours saved annually</h2>
            <p>75% of human campaigns out-performed by AI workflows</p>
            <blockquote>
              <p>“Setting the audience profile with brand context can be so fast and simple. The game-changing bit is agentic workflows.”</p>
              <footer>
                <strong>Alexis Carroll Cline</strong>
                <span>Sr. Director of Marketing</span>
              </footer>
            </blockquote>
            <a className="text-link" href="https://www.jasper.ai/customer-stories" target="_blank" rel="noreferrer">Read Case Studies <ArrowRight size={16} /></a>
          </div>
          <img className="proof-photo" src="/sites/jasper/6ada6748c07554ae541e3740_jasper-proof-alexis-carroll-cline.webp" alt="Alexis Carroll Cline" />
        </div>
      </section>

      <section className="solutions section" id="solutions">
        <div className="container">
          <div className="section-heading">
            <span className="eyebrow">Solutions for Every Marketer</span>
            <h2>From AI chaos to coordinated execution</h2>
          </div>
          <div className="solution-grid">
            {[
              ["Product Marketers", "6ada6ce74de5cc2f004288df_ns-solutions-icon-product.svg"],
              ["Performance Marketers", "6ada6ce74381b507ad1f443d_ns-solutions-icon-performance.svg"],
              ["PR & Comms Marketer", "6ada6ce7e8cee3307a86514a_ns-solutions-icon-comms.svg"],
              ["Brand Marketers", "6ada6ce75c41e6bf3c489aea_ns-solutions-icon-brand.svg"],
              ["Content Marketers", "6ada6ce8bcdf6d92c9ed31ab_ns-solutions-icon-content.svg"],
              ["Field Marketers", "6ada6ce88fbdf65b129d1a1b_ns-solutions-icon-field.svg"],
            ].map(([title, icon]) => (
              <a href="https://www.jasper.ai/solutions" target="_blank" rel="noreferrer" className="solution-card" key={title}>
                <img src={`/sites/jasper/${icon}`} alt="" />
                <h3>{title}</h3>
                <ArrowRight size={18} />
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="security section">
        <div className="container security-layout">
          <div>
            <span className="eyebrow">Enterprise AI you can trust</span>
            <h2>Enterprise-grade security for AI-powered marketing</h2>
          </div>
          <div>
            <p>Enterprise-grade security and an LLM-optimized architecture prioritize your data protection and privacy while providing brand control across your enterprise.</p>
            <a className="button" href="https://www.jasper.ai/security" target="_blank" rel="noreferrer">Get a Demo</a>
          </div>
        </div>
      </section>

      <section className="resources section" id="resources">
        <div className="container">
          <div className="resources-heading">
            <div>
              <span className="eyebrow">Learn more about AI in enterprise marketing</span>
              <h2>Research, insights, and practical guidance</h2>
            </div>
            <a className="text-link" href="https://www.jasper.ai/resources" target="_blank" rel="noreferrer">View all resources <ArrowRight size={16} /></a>
          </div>
          <div className="resource-grid">
            {[
              ["The State of AI in Marketing 2026", "Report", "state-of-ai"],
              ["From Insight to Action: Why Marketers Need Agents to Win AI Search", "Article", "agents-ai-search"],
              ["Jasper Named a Tech Innovator by Gartner", "News", "gartner"],
              ["The GEO Operating Playbook", "Guide", "geo-playbook"],
            ].map(([title, type, key]) => (
              <a className="resource-card" href="https://www.jasper.ai/resources" target="_blank" rel="noreferrer" key={title}>
                <div className="resource-image">
                  {key === "state-of-ai" && <img src="/sites/jasper/6ada7a7af4d7e94f9c2f5fab_jasper-resource-state-of-ai-2026.webp" alt="" />}
                  {key === "agents-ai-search" && <img src="/sites/jasper/6ada7a7a767d03ad202d9f72_jasper-resource-agents-ai-search.webp" alt="" />}
                  {key === "gartner" && <img src="/sites/jasper/6ada7a7a46d84d02116c8def_jasper-resource-gartner-tech-innovator.webp" alt="" />}
                  {key === "geo-playbook" && <img src="/sites/jasper/6ada7a7bab0bd48732cea9b3_jasper-resource-geo-playbook.webp" alt="" />}
                </div>
                <span>{type}</span>
                <h3>{title}</h3>
              </a>
            ))}
          </div>
        </div>
      </section>

      <section className="cta-section">
        <img className="cta-pixel tl" src="/sites/jasper/6ada82f741a7edd190c7c43c_jasper-cta-pixels-top-left.svg" alt="" />
        <img className="cta-pixel tr" src="/sites/jasper/6ada82f76dd3744a32daa7f3_jasper-cta-pixels-top-right.svg" alt="" />
        <img className="cta-pixel bl" src="/sites/jasper/6ada82f8fbf3b5c01843d769_jasper-cta-pixels-bottom-left.svg" alt="" />
        <img className="cta-pixel br" src="/sites/jasper/6ada82f8548cb69b1b1edc2f_jasper-cta-pixels-bottom-right.svg" alt="" />
        <h2>Identify where AI can make the biggest impact</h2>
        <p>Bring your marketing priorities. We&apos;ll work with you to identify the highest-value opportunity, design the right workflow, and show you what it takes to put AI to work.</p>
        <div className="hero-actions">
          <a className="button" href="https://www.jasper.ai/demo" target="_blank" rel="noreferrer">Get a Demo</a>
          <a className="button outline" href="https://app.jasper.ai" target="_blank" rel="noreferrer">Start Free Trial</a>
        </div>
      </section>

      <section className="faq section">
        <div className="container faq-layout">
          <h2>Frequently asked questions about Jasper</h2>
          <div className="faq-list">
            {faqs.map((faq, index) => {
              const open = openFaq === index;
              return (
                <div className="faq-item" key={faq.question}>
                  <button type="button" aria-expanded={open} onClick={() => setOpenFaq(open ? null : index)}>
                    <span>{faq.question}</span>
                    <ChevronDown className={open ? "rotated" : ""} size={20} />
                  </button>
                  {open && <p>{faq.answer}</p>}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </main>
  );
}
