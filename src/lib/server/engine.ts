import { all, execute, one } from "./db";
import { newId } from "./crypto";
import { deliverEmail } from "./email";
import { logAudit, spendCredits } from "./guard";
import { evaluateCondition } from "./workflow";
import type { DraftCheck, StepConfig } from "@/lib/types";

const MAX_STEPS_PER_TICK = 40;
const processing = new Set<string>();

type EnrollmentRow = {
  id: string;
  account_id: string;
  journey_id: string;
  contact_id: string;
  status: string;
  current_step_id: string | null;
  branch_return_id: string | null;
  test_mode: number;
  last_error: string | null;
};

type StepRow = {
  id: string;
  parent_id: string | null;
  branch_label: string | null;
  sort: number;
  type: string;
  title: string;
  detail: string;
  config_json: string;
};

type ContactRow = {
  id: string;
  name: string;
  email: string;
  workspace_id: string;
  intent: number;
  stage: string;
  enriched: number;
};

type JourneyRow = { id: string; name: string; status: string; workspace_id: string };

function parseConfig(value: string): StepConfig {
  try {
    return JSON.parse(value) as StepConfig;
  } catch {
    return {};
  }
}

function contactFor(contactId: string): ContactRow | undefined {
  return one<ContactRow>(
    "SELECT id, name, email, workspace_id, intent, stage, enriched FROM contacts WHERE id = ?",
    [contactId],
  ) as ContactRow | undefined;
}

function getStep(stepId: string): StepRow | undefined {
  return one<StepRow>(
    "SELECT id, parent_id, branch_label, sort, type, title, detail, config_json FROM journey_steps WHERE id = ?",
    [stepId],
  );
}

function nextSibling(journeyId: string, parentId: string | null, sort: number): string | null {
  const row = one<{ id: string }>(
    `SELECT id FROM journey_steps
     WHERE journey_id = ? AND sort > ?
       AND ((parent_id IS NULL AND ? IS NULL) OR parent_id = ?)
     ORDER BY sort ASC LIMIT 1`,
    [journeyId, sort, parentId, parentId],
  );
  return row?.id ?? null;
}

function nextCursor(
  journeyId: string,
  step: StepRow,
  branchReturnId: string | null,
): string | null {
  const sibling = nextSibling(journeyId, step.parent_id, step.sort);
  if (sibling) return sibling;
  if (step.parent_id && branchReturnId) return branchReturnId;
  return null;
}

function updateCursor(
  enrollmentId: string,
  currentStepId: string | null,
  branchReturnId: string | null,
  nextRunAt: string,
) {
  execute(
    `UPDATE enrollments SET current_step_id = ?, branch_return_id = ?, next_run_at = ?, updated_at = ?
     WHERE id = ?`,
    [currentStepId, branchReturnId, nextRunAt, new Date().toISOString(), enrollmentId],
  );
}

function finish(enrollmentId: string, status: "completed" | "exited" | "paused", reason?: string) {
  const now = new Date().toISOString();
  execute(
    `UPDATE enrollments SET status = ?, current_step_id = NULL, updated_at = ?,
       completed_at = CASE WHEN ? = 'paused' THEN NULL ELSE ? END, last_error = ?
     WHERE id = ?`,
    [status, now, status, now, reason ?? null, enrollmentId],
  );
}

export async function enrollContact(
  accountId: string,
  journeyId: string,
  contactId: string,
  options: { testMode?: boolean; runNow?: boolean; actor?: string } = {},
): Promise<{ ok: true; enrollmentId: string } | { ok: false; error: string }> {
  const journey = one<JourneyRow>(
    "SELECT id, name, status, workspace_id FROM journeys WHERE id = ? AND account_id = ?",
    [journeyId, accountId],
  );
  if (!journey) return { ok: false, error: "Journey not found." };
  if (journey.status !== "live" && !options.testMode) {
    return { ok: false, error: "Activate the journey before enrolling contacts." };
  }
  const contact = contactFor(contactId);
  if (!contact) return { ok: false, error: "Contact not found." };
  if (contact.workspace_id !== journey.workspace_id) {
    return { ok: false, error: "That contact belongs to a different workspace." };
  }

  const existing = one<{ id: string }>(
    `SELECT id FROM enrollments
     WHERE journey_id = ? AND contact_id = ? AND status IN ('active', 'awaiting_review')
     LIMIT 1`,
    [journeyId, contactId],
  );
  if (existing) return { ok: false, error: "Contact is already in this journey." };

  const entry = one<{ id: string }>(
    `SELECT id FROM journey_steps
     WHERE journey_id = ? AND parent_id IS NULL AND sort = 1 LIMIT 1`,
    [journeyId],
  );
  if (!entry) return { ok: false, error: "This journey has no step after its trigger." };

  const enrollmentId = newId("enr");
  const now = new Date().toISOString();
  execute(
    `INSERT INTO enrollments
      (id, account_id, journey_id, contact_id, status, current_step_id, branch_return_id,
       next_run_at, test_mode, started_at, updated_at)
     VALUES (?, ?, ?, ?, 'active', ?, NULL, ?, ?, ?, ?)`,
    [
      enrollmentId,
      accountId,
      journeyId,
      contactId,
      entry.id,
      now,
      options.testMode ? 1 : 0,
      now,
      now,
    ],
  );
  logAudit(
    accountId,
    contact.workspace_id,
    `${options.testMode ? "Test enrolled" : "Enrolled"} ${contact.name} in ${journey.name}`,
    options.actor ?? "System",
    "auto",
    enrollmentId,
  );

  if (options.runNow !== false) {
    await processEnrollment(enrollmentId);
  }
  return { ok: true, enrollmentId };
}

export async function processDueEnrollments(limit = 25): Promise<number> {
  const rows = all<{ id: string }>(
    `SELECT id FROM enrollments
     WHERE status = 'active' AND next_run_at <= ?
     ORDER BY next_run_at ASC LIMIT ?`,
    [new Date().toISOString(), limit],
  );
  for (const row of rows) {
    await processEnrollment(row.id);
  }
  return rows.length;
}

export async function processEnrollment(enrollmentId: string): Promise<void> {
  if (processing.has(enrollmentId)) return;
  processing.add(enrollmentId);

  try {
    let enrollment = one<EnrollmentRow>(
      `SELECT id, account_id, journey_id, contact_id, status, current_step_id,
              branch_return_id, test_mode, last_error
       FROM enrollments WHERE id = ?`,
      [enrollmentId],
    );
    if (!enrollment || enrollment.status !== "active") return;

    const journey = one<JourneyRow>(
      "SELECT id, name, status, workspace_id FROM journeys WHERE id = ?",
      [enrollment.journey_id],
    );
    const contact = contactFor(enrollment.contact_id);
    if (!journey || !contact) {
      finish(enrollmentId, "paused", "Journey or contact is missing.");
      return;
    }

    for (let index = 0; index < MAX_STEPS_PER_TICK; index += 1) {
      if (!enrollment.current_step_id) {
        finish(enrollmentId, "completed");
        logAudit(
          enrollment.account_id,
          journey.workspace_id,
          `Journey completed · ${journey.name}`,
          "Engine",
          "approved",
          enrollmentId,
        );
        return;
      }

      const step = getStep(enrollment.current_step_id);
      if (!step) {
        finish(enrollmentId, "completed");
        return;
      }
      const config = parseConfig(step.config_json);
      const now = new Date().toISOString();

      if (step.type === "wait") {
        const hours = Number(config.hours ?? 2);
        const delay = enrollment.test_mode
          ? 5_000
          : Math.max(1, hours) * 60 * 60 * 1000;
        const next = nextCursor(enrollment.journey_id, step, enrollment.branch_return_id);
        updateCursor(
          enrollmentId,
          next,
          next === enrollment.branch_return_id ? null : enrollment.branch_return_id,
          new Date(Date.now() + delay).toISOString(),
        );
        return;
      }

      if (step.type === "rule") {
        const passed = evaluateCondition(config, {
          intent: contact.intent,
          stage: contact.stage,
          enriched: Boolean(contact.enriched),
        });
        if (!passed) {
          finish(enrollmentId, "exited", "Rule condition was not met.");
          logAudit(
            enrollment.account_id,
            journey.workspace_id,
            `${contact.name} exited ${journey.name} · rule not met`,
            "Engine",
            "paused",
            enrollmentId,
          );
          return;
        }
        const next = nextCursor(enrollment.journey_id, step, enrollment.branch_return_id);
        updateCursor(enrollmentId, next, enrollment.branch_return_id, now);
        enrollment = { ...enrollment, current_step_id: next };
        continue;
      }

      if (step.type === "branch") {
        const passed = evaluateCondition(config, {
          intent: contact.intent,
          stage: contact.stage,
          enriched: Boolean(contact.enriched),
        });
        const children = all<StepRow>(
          "SELECT id, parent_id, branch_label, sort, type, title, detail, config_json FROM journey_steps WHERE parent_id = ? ORDER BY sort ASC",
          [step.id],
        );
        const preferred = passed ? /^(yes|true)/i : /^(no|false)/i;
        const target =
          children.find((child) => preferred.test(child.branch_label ?? "")) ??
          children[passed ? 0 : children.length - 1];
        const after = nextSibling(enrollment.journey_id, step.parent_id, step.sort);
        if (target) {
          updateCursor(enrollmentId, target.id, after, now);
          enrollment = {
            ...enrollment,
            current_step_id: target.id,
            branch_return_id: after,
          };
        } else {
          updateCursor(enrollmentId, after, null, now);
          enrollment = { ...enrollment, current_step_id: after, branch_return_id: null };
        }
        continue;
      }

      if (step.type === "send") {
        const subject = config.subject ?? step.title;
        const body = config.body ?? step.detail;
        const delivery =
          enrollment.test_mode || config.channel === "sms"
            ? ({
                status: "simulated" as const,
                provider: enrollment.test_mode ? "test" : "sms-outbox",
              })
            : await deliverEmail(contact.email, subject, body);
        execute(
          `INSERT INTO messages
            (id, account_id, workspace_id, contact_id, enrollment_id, channel, subject, body,
             status, provider, sent_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            newId("msg"),
            enrollment.account_id,
            contact.workspace_id,
            contact.id,
            enrollment.id,
            config.channel ?? "email",
            subject,
            body,
            delivery.status,
            delivery.provider,
            new Date().toISOString(),
            new Date().toISOString(),
          ],
        );
        const deliveryLabel =
          delivery.status === "sent" ? "Sent" : delivery.status === "failed" ? "Failed" : "Queued";
        logAudit(
          enrollment.account_id,
          contact.workspace_id,
          `${deliveryLabel} “${subject}” to ${contact.name}`,
          "Engine",
          delivery.status === "failed" ? "failed" : "sent",
          enrollment.id,
        );
        const next = nextCursor(enrollment.journey_id, step, enrollment.branch_return_id);
        const cleared: string | null =
          next === enrollment.branch_return_id ? null : enrollment.branch_return_id;
        updateCursor(enrollmentId, next, cleared, now);
        enrollment = { ...enrollment, current_step_id: next, branch_return_id: cleared };
        continue;
      }

      if (step.type === "agent") {
        const cost = config.action === "draft" ? 6 : config.action === "summarise" ? 4 : 2;
        const error = spendCredits(
          enrollment.account_id,
          contact.workspace_id,
          cost,
          "agent",
          `Journey agent · ${step.title}`,
        );
        if (error) {
          finish(enrollmentId, "paused", error);
          logAudit(
            enrollment.account_id,
            contact.workspace_id,
            `Agent paused in ${journey.name} · ${error}`,
            "Guardrails",
            "paused",
            enrollment.id,
          );
          return;
        }
        if (config.action === "enrich") {
          execute(
            "UPDATE contacts SET enriched = 1, owner = 'Agent · Enrichment', updated_at = ? WHERE id = ?",
            [now, contact.id],
          );
        }
        logAudit(
          enrollment.account_id,
          contact.workspace_id,
          `Agent ran “${step.title}” · ${cost} credits`,
          "Agent",
          "auto",
          enrollment.id,
        );
        const next = nextCursor(enrollment.journey_id, step, enrollment.branch_return_id);
        const cleared: string | null =
          next === enrollment.branch_return_id ? null : enrollment.branch_return_id;
        updateCursor(enrollmentId, next, cleared, now);
        enrollment = { ...enrollment, current_step_id: next, branch_return_id: cleared };
        continue;
      }

      if (step.type === "review") {
        if (enrollment.test_mode) {
          const next = nextCursor(enrollment.journey_id, step, enrollment.branch_return_id);
          const cleared: string | null =
            next === enrollment.branch_return_id ? null : enrollment.branch_return_id;
          updateCursor(enrollmentId, next, cleared, now);
          enrollment = { ...enrollment, current_step_id: next, branch_return_id: cleared };
          logAudit(
            enrollment.account_id,
            contact.workspace_id,
            `Test checkpoint auto-approved · ${step.title}`,
            "Test run",
            "auto",
            enrollment.id,
          );
          continue;
        }
        const next = nextCursor(enrollment.journey_id, step, enrollment.branch_return_id);
        const cleared = next === enrollment.branch_return_id ? null : enrollment.branch_return_id;
        execute(
          "INSERT INTO review_items (id, account_id, workspace_id, kind, title, meta, status, entity_type, entity_id, created_at) VALUES (?, ?, ?, 'Agent note', ?, ?, 'pending', 'enrollment', ?, ?)",
          [
            newId("rev"),
            enrollment.account_id,
            contact.workspace_id,
            `${step.title} · ${contact.name}`,
            `${journey.name} · human checkpoint`,
            enrollment.id,
            now,
          ],
        );
        execute(
          `UPDATE enrollments SET status = 'awaiting_review', current_step_id = ?,
             branch_return_id = ?, updated_at = ? WHERE id = ?`,
          [next, cleared, now, enrollment.id],
        );
        logAudit(
          enrollment.account_id,
          contact.workspace_id,
          `${contact.name} paused at a human checkpoint in ${journey.name}`,
          "Engine",
          "held",
          enrollment.id,
        );
        return;
      }

      if (step.type === "goal") {
        finish(enrollmentId, "completed");
        logAudit(
          enrollment.account_id,
          contact.workspace_id,
          `Goal reached · ${journey.name} · ${contact.name}`,
          "Engine",
          "approved",
          enrollment.id,
        );
        return;
      }

      const next = nextCursor(enrollment.journey_id, step, enrollment.branch_return_id);
      updateCursor(enrollmentId, next, enrollment.branch_return_id, now);
      enrollment = { ...enrollment, current_step_id: next };
    }

    finish(enrollmentId, "paused", "Step limit reached for this tick.");
  } catch (error) {
    execute(
      "UPDATE enrollments SET last_error = ?, next_run_at = ? WHERE id = ?",
      [
        error instanceof Error ? error.message.slice(0, 240) : "Unknown engine error",
        new Date(Date.now() + 5 * 60 * 1000).toISOString(),
        enrollmentId,
      ],
    );
  } finally {
    processing.delete(enrollmentId);
  }
}

export async function resolveReview(
  accountId: string,
  actor: string,
  reviewId: string,
  decision: "approved" | "changes",
): Promise<{ ok: true; message: string } | { ok: false; error: string }> {
  const review = one<{
    id: string;
    workspace_id: string;
    title: string;
    status: string;
    entity_type: string | null;
    entity_id: string | null;
  }>(
    "SELECT id, workspace_id, title, status, entity_type, entity_id FROM review_items WHERE id = ? AND account_id = ?",
    [reviewId, accountId],
  );
  if (!review) return { ok: false, error: "Review item not found." };
  if (review.status !== "pending") return { ok: false, error: "That item is already resolved." };

  const now = new Date().toISOString();
  execute(
    "UPDATE review_items SET status = ?, decided_by = ?, decided_at = ? WHERE id = ?",
    [decision, actor, now, reviewId],
  );

  if (review.entity_type === "draft" && review.entity_id) {
    const draft = one<{ id: string; checks_json: string; approved_by: string | null }>(
      "SELECT id, checks_json, approved_by FROM drafts WHERE id = ? AND account_id = ?",
      [review.entity_id, accountId],
    );
    if (draft) {
      let checks: DraftCheck[] = [];
      try {
        checks = JSON.parse(draft.checks_json) as DraftCheck[];
      } catch {
        checks = [];
      }
      const updated = checks.map((check) =>
        check.label === "Human checkpoint"
          ? {
              ...check,
              state: decision === "approved" ? ("pass" as const) : ("pending" as const),
              note:
                decision === "approved"
                  ? `Approved by ${actor}`
                  : "Changes requested · approval withdrawn",
            }
          : check,
      );
      execute(
        "UPDATE drafts SET status = ?, checks_json = ?, approved_by = ?, approved_at = ? WHERE id = ?",
        [
          decision === "approved" ? "approved" : "changes_requested",
          JSON.stringify(updated),
          decision === "approved" ? actor : null,
          decision === "approved" ? now : null,
          draft.id,
        ],
      );
    }
  }

  if (review.entity_type === "enrollment" && review.entity_id) {
    if (decision === "approved") {
      execute(
        "UPDATE enrollments SET status = 'active', next_run_at = ?, last_error = NULL, updated_at = ? WHERE id = ?",
        [now, now, review.entity_id],
      );
      await processEnrollment(review.entity_id);
    } else {
      finish(review.entity_id, "exited", "Changes requested at a human checkpoint.");
    }
  }

  logAudit(
    accountId,
    review.workspace_id,
    `${decision === "approved" ? "Approved" : "Requested changes"} · ${review.title}`,
    actor,
    decision === "approved" ? "approved" : "held",
    reviewId,
  );

  return {
    ok: true,
    message:
      decision === "approved"
        ? "Approved · the journey or draft can continue"
        : "Changes requested · returned to its owner",
  };
}

export async function resumeEnrollment(enrollmentId: string) {
  execute(
    "UPDATE enrollments SET status = 'active', next_run_at = ?, updated_at = ? WHERE id = ?",
    [new Date().toISOString(), new Date().toISOString(), enrollmentId],
  );
  await processEnrollment(enrollmentId);
}

export async function startJourneysForEvent(
  accountId: string,
  workspaceId: string,
  eventType: string,
  contactId: string,
): Promise<string[]> {
  const journeys = all<{ id: string; name: string }>(
    "SELECT id, name FROM journeys WHERE account_id = ? AND workspace_id = ? AND trigger_event = ? AND status = 'live'",
    [accountId, workspaceId, eventType],
  );
  const enrolled: string[] = [];
  for (const journey of journeys) {
    const duplicate = one<{ id: string }>(
      "SELECT id FROM enrollments WHERE journey_id = ? AND contact_id = ? AND status IN ('active','awaiting_review')",
      [journey.id, contactId],
    );
    if (duplicate) continue;
    const result = await enrollContact(accountId, journey.id, contactId, {
      actor: "Event API",
      runNow: false,
    });
    if (result.ok) enrolled.push(journey.name);
  }
  return enrolled;
}
