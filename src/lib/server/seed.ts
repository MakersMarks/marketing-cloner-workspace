import type { DatabaseSync } from "node:sqlite";
import {
  AGENT_TASKS,
  APPS,
  APP_SPEND,
  AUDIT_LOG,
  JOURNEYS,
  LEADS,
  REVIEW_ITEMS,
  RULE_CHECKS,
  type AppKey,
  type FlowNode,
} from "@/components/hub/data";
import { newApiKey, newId, hashPassword } from "./crypto";
import { deliveryProvider } from "./email";

type Param = string | number | null;

const HOUR = 60 * 60 * 1000;
const DAY = 24 * HOUR;

function run(db: DatabaseSync, sql: string, params: Param[] = []) {
  db.prepare(sql).run(...params);
}

function iso(offsetMs: number) {
  return new Date(Date.now() - offsetMs).toISOString();
}

function domainFor(company: string) {
  const base = company
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 24);
  return `${base || "example"}.com`;
}

const TRIGGER_EVENTS: Record<string, string> = {
  "journey-bundles": "checkout.abandoned",
  "journey-expansion": "trial.started",
  "journey-editorial": "newsletter.subscribed",
  "journey-renewal": "usage.dropped",
};

function waitHours(title: string): number {
  const match = title.match(/(\d+)\s*(hour|day)/i);
  if (!match) return 2;
  const amount = Number(match[1]);
  return /day/i.test(match[2]) ? amount * 24 : amount;
}

function configFor(node: FlowNode) {
  switch (node.type) {
    case "trigger":
      return { event: TRIGGER_EVENTS[node.id] ?? "custom.event" };
    case "wait":
      return { hours: waitHours(node.title) };
    case "rule":
      return { field: "enriched" as const, op: "eq" as const, value: 1 };
    case "branch":
      return { field: "intent" as const, op: "gte" as const, value: 70 };
    case "send":
      return {
        channel: /sms/i.test(node.title) ? ("sms" as const) : ("email" as const),
        subject: node.title,
        body: node.detail,
      };
    case "agent":
      return {
        action: /rewrite|draft/i.test(node.title)
          ? ("draft" as const)
          : /pick|summar/i.test(node.title)
            ? ("summarise" as const)
            : ("enrich" as const),
      };
    default:
      return {};
  }
}

function insertStep(
  db: DatabaseSync,
  journeyId: string,
  node: FlowNode,
  parentId: string | null,
  branchLabel: string | null,
  sort: number,
) {
  const stepId = newId("stp");
  run(
    db,
    `INSERT INTO journey_steps (id, journey_id, parent_id, branch_label, sort, type, title, detail, meta, config_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    [
      stepId,
      journeyId,
      parentId,
      branchLabel,
      sort,
      node.type,
      node.title,
      node.detail,
      node.meta ?? null,
      JSON.stringify(configFor(node)),
    ],
  );
  for (const path of node.paths ?? []) {
    path.nodes.forEach((child, index) => {
      insertStep(db, journeyId, child, stepId, path.label, index);
    });
  }
}

export function seedIfEmpty(db: DatabaseSync) {
  const row = db.prepare("SELECT COUNT(*) AS count FROM accounts").get() as
    | { count: number }
    | undefined;
  if (row && Number(row.count) > 0) return;

  const accountId = "acc_demo";
  const userId = "usr_demo";
  const now = new Date().toISOString();
  run(db, "INSERT INTO accounts (id, name, created_at) VALUES (?, ?, ?)", [
    accountId,
    "Marketing AI demo",
    now,
  ]);
  run(
    db,
    "INSERT INTO users (id, account_id, name, email, password_hash, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    [userId, accountId, "Maya Okafor", "maya@marketing.ai", hashPassword("demo1234"), now],
  );

  seedAccount(db, accountId, { demo: true });
}

export function seedAccount(
  db: DatabaseSync,
  accountId: string,
  options: { demo?: boolean } = {},
) {
  const now = new Date().toISOString();
  const workspaceMap = new Map<AppKey, string>();
  const definitions: { app: (typeof APPS)[number]; key: string }[] = [
    { app: APPS.find((app) => app.key === "meridian") ?? APPS[0], key: "store" },
    { app: APPS.find((app) => app.key === "slate") ?? APPS[1], key: "app" },
    { app: APPS.find((app) => app.key === "fieldnote") ?? APPS[2], key: "editorial" },
  ];

  for (const definition of definitions) {
    const id = newId("ws");
    workspaceMap.set(definition.app.key, id);
    run(
      db,
      `INSERT INTO workspaces (id, account_id, key, name, kind, initials, accent, api_key, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        accountId,
        definition.key,
        definition.app.name,
        definition.app.kind,
        definition.app.initials,
        definition.app.accent,
        newApiKey(),
        now,
      ],
    );
    const cap = definition.key === "store" ? 800 : definition.key === "app" ? 650 : 450;
    run(db, "INSERT INTO workspace_caps (workspace_id, cap, agents_enabled) VALUES (?, ?, 1)", [
      id,
      cap,
    ]);
  }

  run(
    db,
    "INSERT INTO guardrail_settings (account_id, cap, threshold, pause_enabled) VALUES (?, 2000, 90, 1)",
    [accountId],
  );

  const seededContacts: { id: string; name: string; workspaceId: string }[] = [];

  LEADS.forEach((lead, index) => {
    const workspaceId = workspaceMap.get(lead.app);
    if (!workspaceId) return;
    const contactId = newId("con");
    const created = iso(DAY * 6 + HOUR * index);
    const value = Number(lead.value.replace(/[^0-9]/g, "")) || 0;
    const email = `${lead.name.split(" ")[0].toLowerCase()}@${domainFor(lead.company)}`;
    run(
      db,
      `INSERT INTO contacts
        (id, account_id, workspace_id, name, email, company, role, signal, intent, stage, enriched,
         owner, value_cents, fit, region, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        contactId,
        accountId,
        workspaceId,
        lead.name,
        email,
        lead.company,
        lead.role,
        lead.signal,
        lead.intent,
        lead.stage,
        lead.enriched ? 1 : 0,
        lead.owner,
        value * 100,
        lead.fit,
        lead.region,
        JSON.stringify(lead.tags),
        created,
        created,
      ],
    );
    seededContacts.push({ id: contactId, name: lead.name, workspaceId });
    lead.timeline.forEach((entry, entryIndex) => {
      run(
        db,
        `INSERT INTO events (id, account_id, workspace_id, contact_id, type, label, value, occurred_at, created_at)
         VALUES (?, ?, ?, ?, 'signal', ?, NULL, ?, ?)`,
        [
          newId("evt"),
          accountId,
          workspaceId,
          contactId,
          entry.label,
          iso(HOUR * index + entryIndex * 2 * HOUR),
          now,
        ],
      );
    });
  });

  const customers: {
    name: string;
    role: string;
    company: string;
    app: AppKey;
    intent: number;
    value: number;
    region: string;
  }[] = [
    {
      name: "Dana Whitfield",
      role: "Owner",
      company: "Tidewater Home",
      app: "meridian",
      intent: 92,
      value: 6400,
      region: "Austin, US",
    },
    {
      name: "Owen Park",
      role: "Head of Ops",
      company: "Lattice Health",
      app: "slate",
      intent: 89,
      value: 9600,
      region: "Vancouver, CA",
    },
  ];

  customers.forEach((customer, index) => {
    const workspaceId = workspaceMap.get(customer.app);
    if (!workspaceId) return;
    const contactId = newId("con");
    const created = iso(DAY * (22 + index));
    const email = `${customer.name.split(" ")[0].toLowerCase()}@${domainFor(customer.company)}`;
    run(
      db,
      `INSERT INTO contacts
        (id, account_id, workspace_id, name, email, company, role, signal, intent, stage, enriched,
         owner, value_cents, fit, region, tags_json, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, 'Repeat purchase and referral activity', ?, 'Customer', 1,
               'Agent · Scout', ?, 90, ?, '["customer","advocate"]', ?, ?)`,
      [
        contactId,
        accountId,
        workspaceId,
        customer.name,
        email,
        customer.company,
        customer.role,
        customer.intent,
        customer.value * 100,
        customer.region,
        created,
        created,
      ],
    );
    seededContacts.push({ id: contactId, name: customer.name, workspaceId });
    run(
      db,
      `INSERT INTO events (id, account_id, workspace_id, contact_id, type, label, value, occurred_at, created_at)
       VALUES (?, ?, ?, ?, 'purchase', 'Repeat purchase recorded', ?, ?, ?)`,
      [
        newId("evt"),
        accountId,
        workspaceId,
        contactId,
        customer.value,
        iso(DAY * 4),
        now,
      ],
    );
  });

  const seededJourneys: { id: string; workspaceId: string; status: string }[] = [];

  JOURNEYS.forEach((journey) => {
    const workspaceId = workspaceMap.get(journey.app);
    if (!workspaceId) return;
    const journeyId = newId("jrn");
    run(
      db,
      `INSERT INTO journeys (id, account_id, workspace_id, name, goal, status, trigger_event, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        journeyId,
        accountId,
        workspaceId,
        journey.name,
        journey.goal,
        journey.status,
        TRIGGER_EVENTS[journey.id] ?? "custom.event",
        iso(DAY * 30),
        now,
      ],
    );
    journey.steps.forEach((step, index) => {
      insertStep(db, journeyId, step, null, null, index);
    });
    seededJourneys.push({ id: journeyId, workspaceId, status: journey.status });
  });

  function contactInWorkspace(workspaceId: string, offset: number) {
    return seededContacts.filter((contact) => contact.workspaceId === workspaceId)[offset];
  }

  seededJourneys.forEach((journey, journeyIndex) => {
    if (journey.status === "draft") return;
    const current =
      db
        .prepare(
          "SELECT id FROM journey_steps WHERE journey_id = ? AND parent_id IS NULL AND sort = 1 LIMIT 1",
        )
        .get(journey.id) as { id: string } | undefined;
    if (!current) return;
    const contact = contactInWorkspace(journey.workspaceId, 0);
    if (!contact) return;
    const enrollmentId = newId("enr");
    const completed = journeyIndex === 0;
    run(
      db,
      `INSERT INTO enrollments
        (id, account_id, journey_id, contact_id, status, current_step_id, branch_return_id,
         next_run_at, test_mode, started_at, updated_at, completed_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?, 0, ?, ?, ?)`,
      [
        enrollmentId,
        accountId,
        journey.id,
        contact.id,
        completed ? "completed" : "active",
        current.id,
        completed ? iso(DAY) : iso(-HOUR),
        iso(DAY * 5),
        now,
        completed ? iso(DAY) : null,
      ],
    );
    if (completed) {
      run(
        db,
        "UPDATE contacts SET stage = 'Customer', updated_at = ? WHERE id = ?",
        [now, contact.id],
      );
    }
  });

  const messageTemplates = [
    ["Email · cart recap", "Still thinking about your set?"],
    ["Email · proof point", "Three notes from people who built a set"],
    ["In-app checklist", "Your first three notes are waiting"],
    ["Email · welcome essay", "A quiet essay for your Friday"],
    ["Email · reading list", "Two more reads, picked for you"],
    ["SMS · short nudge", "Your set is still saved"],
    ["Email · team templates", "Three templates to share with your team"],
    ["Email · owner note", "A note from your account owner"],
  ];

  const seededProvider = deliveryProvider();
  const seededDelivered = seededProvider !== "outbox";
  messageTemplates.forEach(([subject, fallback], index) => {
    const contact = seededContacts[index % seededContacts.length];
    if (!contact) return;
    run(
      db,
      `INSERT INTO messages
        (id, account_id, workspace_id, contact_id, enrollment_id, channel, subject, body, status, provider, sent_at, created_at)
       VALUES (?, ?, ?, ?, NULL, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId("msg"),
        accountId,
        contact.workspaceId,
        contact.id,
        /sms/i.test(subject) ? "sms" : "email",
        subject,
        fallback,
        seededDelivered ? "sent" : "simulated",
        seededProvider,
        iso(DAY * (index % 6) + HOUR * 2),
        now,
      ],
    );
  });

  const storeWorkspace = workspaceMap.get("meridian");

  AGENT_TASKS.forEach((task) => {
    const workspaceId =
      task.app === "all" ? "all" : (workspaceMap.get(task.app) ?? storeWorkspace ?? "");
    if (!workspaceId) return;
    run(
      db,
      `INSERT INTO agent_tasks
        (id, account_id, workspace_id, title, detail, credits, review_required, agent, status, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, 'ready', ?)`,
      [
        newId("task"),
        accountId,
        workspaceId,
        task.title,
        task.detail,
        task.credits,
        task.review ? 1 : 0,
        task.agent,
        now,
      ],
    );
  });

  const draftId = newId("drf");
  const draftChecks = [
    { label: "Voice profile", state: "pass", note: "Confident tone · 94% match" },
    { label: "Banned phrasing", state: "pass", note: "None found" },
    { label: "Claim source", state: "warn", note: "“15%” needs a linked proof point" },
    { label: "Human checkpoint", state: "pending", note: "Approval required before publish" },
  ];
  run(
    db,
    `INSERT INTO drafts
      (id, account_id, workspace_id, channel, tone, brief, subject, paragraphs_json, cta,
       status, checks_json, provider, credits, created_at)
     VALUES (?, ?, ?, 'email', 'Confident', ?, ?, ?, ?, 'pending_review', ?, 'local', 6, ?)`,
    [
      draftId,
      accountId,
      storeWorkspace ?? "",
      "Announce the new bundle builder: pick any three pieces and save 15%, with free returns for 30 days.",
      "Build a set. Keep 15% off.",
      JSON.stringify([
        "The bundle builder is live. Pick any three pieces and the 15% set discount lands before checkout.",
        "No code to remember, no minimum beyond three, and the mix can change until it feels right.",
        "Returns stay free for 30 days. That is the whole offer, with no countdown attached.",
      ]),
      "Build your set",
      JSON.stringify(draftChecks),
      iso(40 * 60 * 1000),
    ],
  );

  REVIEW_ITEMS.forEach((item, index) => {
    const workspaceId = workspaceMap.get(item.app) ?? storeWorkspace ?? "";
    const linkedDraft = index === 0;
    run(
      db,
      `INSERT INTO review_items
        (id, account_id, workspace_id, kind, title, meta, status, entity_type, entity_id, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 'pending', ?, ?, ?)`,
      [
        newId("rev"),
        accountId,
        workspaceId,
        item.kind,
        item.title,
        item.meta,
        linkedDraft ? "draft" : null,
        linkedDraft ? draftId : null,
        iso(HOUR * (index + 1)),
      ],
    );
  });

  RULE_CHECKS.forEach((rule) => {
    run(
      db,
      `INSERT INTO rules (id, account_id, key, name, detail, enabled, last_run, tone)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        newId("rule"),
        accountId,
        rule.id,
        rule.name,
        rule.detail,
        rule.enabled ? 1 : 0,
        rule.last,
        rule.tone,
      ],
    );
  });

  AUDIT_LOG.forEach((entry, index) => {
    run(
      db,
      `INSERT INTO audit_log (id, account_id, workspace_id, action, actor, state, entity, created_at)
       VALUES (?, ?, ?, ?, ?, ?, NULL, ?)`,
      [
        newId("aud"),
        accountId,
        storeWorkspace ?? null,
        entry.action,
        entry.who,
        entry.state,
        iso(HOUR * (index + 1)),
      ],
    );
  });

  const tones = { confident: 72, warm: 58, technical: 44, playful: 18 };
  run(
    db,
    `INSERT INTO voice_profiles (id, account_id, name, tones_json, banned_json, reading_level, updated_at)
     VALUES (?, ?, 'Shared house style', ?, ?, 'Grade 7 · plain English', ?)`,
    [
      newId("voice"),
      accountId,
      JSON.stringify(tones),
      JSON.stringify(["game-changing", "revolutionary", "synergy"]),
      now,
    ],
  );

  const knowledge: [string, string][] = [
    [
      "Brand promise",
      "Calm, useful products and plain language. We never use countdowns, fake scarcity or unverified superlatives.",
    ],
    [
      "Bundle builder",
      "Customers can pick any three pieces to save 15%. Returns are free for 30 days and the discount stays live while they decide.",
    ],
    [
      "Audience · independent retailers",
      "Small retail teams who handle marketing themselves. They value time saved, clear pricing and proof from similar stores.",
    ],
    [
      "Proof point · returns",
      "Free returns for 30 days applies to every bundle. This is a policy, not a limited promotion.",
    ],
    [
      "Voice rules",
      "Lead with the situation, not the feature. One claim per paragraph, always sourced. Sentences under twenty words.",
    ],
  ];
  knowledge.forEach(([title, content], index) => {
    run(
      db,
      "INSERT INTO knowledge (id, account_id, title, content, created_at) VALUES (?, ?, ?, ?, ?)",
      [newId("kb"), accountId, title, content, iso(DAY * (10 - index))],
    );
  });

  APP_SPEND.forEach((entry) => {
    const workspaceId = workspaceMap.get(entry.app);
    if (!workspaceId) return;
    const first = Math.floor(entry.used * 0.62);
    const second = entry.used - first;
    run(
      db,
      `INSERT INTO usage_ledger (id, account_id, workspace_id, credits, kind, note, created_at)
       VALUES (?, ?, ?, ?, 'draft', 'Studio generation', ?)`,
      [newId("use"), accountId, workspaceId, first, iso(DAY * 3)],
    );
    run(
      db,
      `INSERT INTO usage_ledger (id, account_id, workspace_id, credits, kind, note, created_at)
       VALUES (?, ?, ?, ?, 'agent', 'Agent run', ?)`,
      [newId("use"), accountId, workspaceId, second, iso(DAY)],
    );
  });

  if (!options.demo) {
    run(
      db,
      `INSERT INTO audit_log (id, account_id, workspace_id, action, actor, state, entity, created_at)
       VALUES (?, ?, ?, 'Workspace created with starter data', 'System', 'auto', NULL, ?)`,
      [newId("aud"), accountId, storeWorkspace ?? null, now],
    );
  }

}
