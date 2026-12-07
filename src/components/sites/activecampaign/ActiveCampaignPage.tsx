"use client";

import { useState } from "react";

const featCards = [
  {
    image: "/sites/activecampaign/welcome-series-atlas.webp",
    title: "Build the flow that’s been on your to-do list for a year",
    text: "You know which lapsed customers need a win-back sequence. Active Intelligence builds it in minutes so it’s live, not sitting in your drafts.",
  },
  {
    image: "/sites/activecampaign/homefront-best-performing-email.webp",
    title: "Stop guessing which email or SMS campaign works",
    text: "Every send gets tested automatically, not just the big campaigns. The version that performs best is the one that goes out. You just approve it.",
  },
  {
    image: "/sites/activecampaign/weekly-performance-report.webp",
    title: "Monday’s marketing report is already done for you",
    text: "Numbers pulled, trends explained, next move drafted: all before you open your laptop. Walk into the meeting with the plan already made.",
  },
  {
    image: "/sites/activecampaign/pietra-lapsed-loyal-segment.webp",
    title: "Make every message count with smarter segmentation",
    text: "Active Intelligence watches engagement and builds the segment. Every group hears from you like you know them. Because, through the data, you do.",
  },
];

const stories = [
  ["image-15.webp", "Toss and Spin", "5x", "customer spend after turning one-time buyers into members"],
  ["image-16.webp", "Frank & Sherri", "52.6%", "customer growth year over year"],
  ["image-17.webp", "University at Albany", "27%", "increase in MBA enrollment"],
  ["image-18.webp", "Spark Joy New York", "3x", "booked sales calls from AI-assisted campaigns"],
];

function Logo() {
  return (
    <a className="ac-logo" href="/activecampaign" aria-label="ActiveCampaign home">
      <span className="ac-logo-mark">A</span>
      <span>activecampaign</span>
    </a>
  );
}

export function ActiveCampaignPage() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [factsOpen, setFactsOpen] = useState(false);
  const [storyIndex, setStoryIndex] = useState(0);

  return (
    <main className="ac-page">
      <header className="ac-header">
        <div className="ac-nav">
          <Logo />
          <nav className="ac-nav-links" aria-label="Primary navigation">
            <a href="#platform">Platform <i /></a>
            <a href="#features">Features <i /></a>
            <a href="#stories">Customers</a>
            <a href="#pricing">Pricing</a>
          </nav>
          <div className="ac-nav-actions">
            <a className="ac-login" href="https://www.activecampaign.com/login">Log in</a>
            <a className="ac-btn ac-btn-small ac-btn-pink" href="https://www.activecampaign.com/free">Start free</a>
          </div>
          <button className="ac-menu-button" type="button" aria-label="Toggle menu" onClick={() => setMenuOpen(!menuOpen)}>
            <span /><span />
          </button>
        </div>
        {menuOpen && (
          <nav className="ac-mobile-menu" aria-label="Mobile navigation">
            <a href="#platform" onClick={() => setMenuOpen(false)}>Platform</a>
            <a href="#features" onClick={() => setMenuOpen(false)}>Features</a>
            <a href="#stories" onClick={() => setMenuOpen(false)}>Customers</a>
            <a href="#pricing" onClick={() => setMenuOpen(false)}>Pricing</a>
            <a className="ac-btn ac-btn-pink" href="https://www.activecampaign.com/free">Start free</a>
          </nav>
        )}
      </header>

      <section className="ac-hero" id="platform">
        <div className="ac-hero-orbit ac-hero-orbit-left" />
        <div className="ac-hero-orbit ac-hero-orbit-right" />
        <div className="ac-shell ac-hero-copy">
          <h1>Run the marketing<br />you never had time for</h1>
          <p>Take everyday campaign, automation, and reporting tasks off your list, so you can focus on the deeper marketing only you can do.</p>
          <div className="ac-hero-actions">
            <a className="ac-btn ac-btn-pink" href="https://www.activecampaign.com/free">Start free <span>→</span></a>
            <a className="ac-btn ac-btn-outline" href="https://www.activecampaign.com/demo">Book a demo</a>
          </div>
          <small>No credit card required</small>
        </div>
        <div className="ac-hero-workbench" aria-label="ActiveCampaign product preview">
          <div className="ac-workbench-task">ELENA’S TASKS <b>4 of 5 complete</b></div>
          <div className="ac-workbench-board">
            <aside>
              <b>activecampaign</b>
              <span className="on">Overview</span><span>Campaigns</span><span>Automations</span><span>Segments</span>
            </aside>
            <div className="ac-workbench-main">
              <div className="ac-workbench-greeting"><b>Good morning, Elena</b><i /></div>
              <div className="ac-workbench-ai"><span>✦</span><div><b>Active Intelligence</b><p>Here’s what moved forward overnight.</p></div></div>
              <div className="ac-workbench-cards">
                <div><span>Campaign</span><b>Welcome series</b><em>Started</em></div>
                <div><span>Automation</span><b>Win-back flow</b><em>Built</em></div>
                <div><span>Report</span><b>Weekly pulse</b><em>Ready</em></div>
              </div>
            </div>
          </div>
        </div>
      </section>

      <section className="ac-intro">
        <div className="ac-shell ac-intro-grid">
          <div className="ac-intro-copy">
            <p className="ac-eyebrow"><span>✦</span> Active Intelligence, built into ActiveCampaign</p>
            <h2>Knows your business,<br />and gets smarter by the hour</h2>
            <p>Active Intelligence knows what you do, who your customers are, and how your business runs. Instead of generic templates to fix or adapt, you get market-ready campaigns and automations that already feel like yours.</p>
            <a className="ac-text-link" href="https://www.activecampaign.com/active-intelligence">Meet Active Intelligence <span>→</span></a>
          </div>
          <div className="ac-night-card">
            <div className="ac-night-header"><span>✦</span><b>Active Intelligence</b><i>Live</i></div>
            <p>Sundays, 9:00 pm. First run tonight.</p>
            <div className="ac-night-rows"><span><i />Customer segments refreshed</span><span><i />Win-back flow drafted</span><span><i />Weekly report prepared</span></div>
          </div>
        </div>
      </section>

      <section className="ac-stats">
        <div className="ac-shell ac-stats-grid">
          <div><strong>75%</strong><p>higher engagement for accounts using Active Intelligence</p></div>
          <div><strong>10</strong><p>hours saved weekly to re-invest back into deeper marketing</p></div>
          <div><strong>#1</strong><p>in deliverability, with an industry-leading 94.2% rate</p></div>
          <div><strong>G2</strong><p>4.4 average rating across 14,500+ reviews</p></div>
        </div>
      </section>

      <section className="ac-features" id="features">
        <div className="ac-shell ac-feature-grid">
          {featCards.map((card) => (
            <article className="ac-feature-card" key={card.title}>
              <img src={card.image} alt="" />
              <h3>{card.title}</h3>
              <p>{card.text}</p>
              <a className="ac-text-link" href="https://www.activecampaign.com/marketing-automation">Learn more <span>→</span></a>
            </article>
          ))}
        </div>
      </section>

      <section className="ac-week">
        <div className="ac-shell">
          <div className="ac-section-heading">
            <h2>Here’s what your new work week looks like</h2>
            <p>Every move you make sets up the next. Watch the week’s wins stack up.</p>
          </div>
          <div className="ac-week-grid">
            {[
              ["Monday", "Start the week with a clean account", "The audit you scheduled checked list hygiene, tagging and deliverability while you were offline."],
              ["Tuesday", "Know first when your market moves", "A competitor changed their pricing overnight. A reply campaign in your voice is ready."],
              ["Wednesday", "Launch everywhere your customers are", "Drop in the launch brief. Active Intelligence drafts email, SMS and WhatsApp messages."],
              ["Thursday", "Catch what breaks before anyone sees it", "Dead ends and errors are flagged on the canvas and explained, with the fix drafted."],
            ].map(([day, title, text], index) => (
              <article className={index === 0 ? "ac-day active" : "ac-day"} key={day}>
                <span>{day}</span>
                <div className="ac-day-preview"><i /><i /><i /></div>
                <h3>{title}</h3>
                <p>{text}</p>
              </article>
            ))}
          </div>
        </div>
      </section>

      <section className="ac-split">
        <div className="ac-shell ac-split-grid">
          <div className="ac-split-copy">
            <h2>Run your marketing from ChatGPT, Claude, or your custom agents</h2>
            <p>Your account, your history, and your context go wherever you&apos;re already thinking. Ask real questions and act from the tools you use.</p>
            <a className="ac-btn ac-btn-outline" href="https://www.activecampaign.com/mcp">Connect in seconds <span>→</span></a>
          </div>
          <div className="ac-mcp-preview">
            <div className="ac-chat-top"><b>ChatGPT</b><span>•••</span></div>
            <div className="ac-chat-bubble">What campaigns performed best this week?</div>
            <div className="ac-chat-answer"><span>✦</span><p><b>3 campaigns stood out</b><br />Your welcome series led with 52.6% engagement.</p></div>
            <div className="ac-chat-input">Ask a follow-up… <i>↑</i></div>
          </div>
        </div>
      </section>

      <section className="ac-unlocks">
        <div className="ac-shell">
          <div className="ac-section-heading">
            <h2>Be the marketer you always wanted to be</h2>
            <p>Do more with the same team and get better results.</p>
          </div>
          <div className="ac-unlock-grid">
            {[
              ["Build the track record, not just the checklist", "Every launch builds on the last."],
              ["Get ideas off the roadmap and into the market", "The campaigns, tests, and segments sit live."],
              ["Free up your team for deeper work", "86% of customers say ActiveCampaign freed them up."],
              ["Walk into the next idea with receipts", "Every result traces back to something you proved."],
            ].map(([title, text]) => <article key={title}><span>✦</span><h3>{title}</h3><p>{text}</p></article>)}
          </div>
        </div>
      </section>

      <section className="ac-stories" id="stories">
        <div className="ac-shell">
          <div className="ac-section-heading">
            <h2>Big ideas, built by real marketers</h2>
            <p>Real accounts, verified results, in their own words.</p>
          </div>
          <div className="ac-story-viewport">
            {stories.map(([image, name, stat, text], index) => (
              <article className={index === storyIndex ? "ac-story active" : "ac-story"} key={name}>
                <img src={`/sites/activecampaign/${image}`} alt="" />
                <div><p>Founder story · {name}</p><strong>{stat}</strong><h3>{text}</h3><a href="https://www.activecampaign.com/customers">Read the story →</a></div>
              </article>
            ))}
          </div>
          <div className="ac-story-controls">
            <button type="button" aria-label="Previous story" onClick={() => setStoryIndex((storyIndex + stories.length - 1) % stories.length)}>←</button>
            <button type="button" aria-label="Next story" onClick={() => setStoryIndex((storyIndex + 1) % stories.length)}>→</button>
          </div>
        </div>
      </section>

      <section className="ac-built">
        <div className="ac-shell ac-built-inner">
          <div>
            <p className="ac-eyebrow">The customer AI lab</p>
            <h2>Built alongside the marketers who push the boundaries</h2>
            <p>ActiveCampaign is built by marketers, for marketers. Our team runs on it, and thousands more push it further every week.</p>
            <a className="ac-text-link" href="https://www.activecampaign.com/about">See what we shipped <span>→</span></a>
          </div>
        </div>
      </section>

      <section className="ac-cta" id="pricing">
        <div className="ac-shell ac-cta-inner">
          <h2>Run the marketing you never had time for</h2>
          <p>14-day free trial. No credit card required. Guaranteed results.</p>
          <a className="ac-btn ac-btn-pink" href="https://www.activecampaign.com/free">Start your free trial <span>→</span></a>
        </div>
      </section>

      <section className="ac-connectors">
        <div className="ac-shell ac-connectors-grid">
          <div className="ac-connectors-copy">
            <p className="ac-eyebrow">Active Intelligence connectors</p>
            <h2>Bring context from every app into one place</h2>
            <p>Stripe tells it what’s selling. Google Ads tells it what’s converting. Every other app fills in the rest.</p>
            <a className="ac-text-link" href="https://www.activecampaign.com/apps">Explore connectors <span>→</span></a>
          </div>
          <div className="ac-apps" aria-hidden="true"><b>S</b><b>G</b><b>M</b><b>∞</b><b>▣</b></div>
        </div>
      </section>

      <section className="ac-facts">
        <button className="ac-facts-bar" type="button" aria-expanded={factsOpen} onClick={() => setFactsOpen(!factsOpen)}>
          <span>The facts about ActiveCampaign</span>
          <b>{factsOpen ? "Hide the facts" : "Show all facts"} <i>{factsOpen ? "−" : "+"}</i></b>
        </button>
        {factsOpen && (
          <div className="ac-facts-body ac-shell">
            <h2>The facts about ActiveCampaign</h2>
            <p><b>What is ActiveCampaign?</b> ActiveCampaign is an AI marketing platform for small and midsize businesses. The platform combines email marketing, marketing automation, CRM, SMS and WhatsApp messaging, and transactional email.</p>
            <p><b>What does ActiveCampaign do?</b> ActiveCampaign includes a CRM, deal pipelines, lead scoring, landing pages, forms and 250+ email templates.</p>
            <p><b>How much does it cost?</b> Four plans are available: Starter, Plus, Pro and Enterprise.</p>
          </div>
        )}
      </section>

      <footer className="ac-footer">
        <div className="ac-shell ac-footer-grid">
          <div><Logo /><p>Autonomous marketing for businesses ready to grow.</p></div>
          <div><h3>Platform</h3><a href="https://www.activecampaign.com/marketing-automation">Marketing Automation</a><a href="https://www.activecampaign.com/email-marketing">Email Marketing</a><a href="https://www.activecampaign.com/crm">CRM</a></div>
          <div><h3>Resources</h3><a href="https://www.activecampaign.com/blog">Blog</a><a href="https://www.activecampaign.com/customers">Customer Stories</a><a href="https://www.activecampaign.com/apps">Apps</a></div>
          <div><h3>Company</h3><a href="https://www.activecampaign.com/about">About Us</a><a href="https://www.activecampaign.com/careers">Careers</a><a href="https://www.activecampaign.com/contact">Contact Us</a></div>
        </div>
        <div className="ac-shell ac-footer-bottom"><span>© 2026 ActiveCampaign</span><span>Privacy · Terms · Trust Center</span></div>
      </footer>
    </main>
  );
}
