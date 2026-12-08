import { getCurrentUser } from "@/lib/server/auth";
import { fail, failWith, number, record, respond, sameOrigin, text } from "@/lib/server/api";
import {
  addKnowledgeAction,
  addStepAction,
  createJourneyAction,
  createOutreachDraftAction,
  decideDraftAction,
  enrichContactAction,
  enrollContactAction,
  generateDraftAction,
  recordSyncAction,
  repurposeDraftAction,
  rotateApiKeyAction,
  runAgentTaskAction,
  setJourneyStatusAction,
  updateGuardrailsAction,
  updateStepAction,
  updateVoiceAction,
  type ActionResult,
} from "@/lib/server/actions";
import { enrollContact, resolveReview } from "@/lib/server/engine";
import {
  addSlot,
  approveAllPending,
  approvePost,
  discardPost,
  removeSlot,
  runAutopilot,
  saveAutopilot,
} from "@/lib/server/autopilot";
import { analyzeBrand } from "@/lib/server/brand";
import { renderSocialCard } from "@/lib/server/graphics";
import { runResearch } from "@/lib/server/research";
import {
  composeSocialPosts,
  connectSocialAccount,
  disconnectSocialAccount,
  publishSocialPost,
  renderSocialVideoAction,
  scheduleSocialPost,
} from "@/lib/server/social";
import { one } from "@/lib/server/db";
import type { StepConfig } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const user = await getCurrentUser();
  if (!user) return fail("Sign in required.", 401);
  if (!sameOrigin(request)) return fail("Cross-origin request blocked.", 403);

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return fail("Invalid request.");
  }
  const payload = record(body);
  const type = text(payload.type);
  const finish = (result: ActionResult) =>
    result.ok ? respond(user, result.message) : failWith(user, result.error);

  try {
    switch (type) {
      case "enrich":
        return finish(enrichContactAction(user.accountId, user.name, text(payload.contactId)));

      case "enroll":
        return finish(
          await enrollContactAction(
            user.accountId,
            user.name,
            text(payload.contactId),
            text(payload.journeyId) || undefined,
          ),
        );

      case "outreach":
        return finish(
          await createOutreachDraftAction(user.accountId, user.name, text(payload.contactId)),
        );

      case "agent":
        return finish(await runAgentTaskAction(user.accountId, user.name, text(payload.taskId)));

      case "review": {
        const decision = text(payload.decision) === "approved" ? "approved" : "changes";
        return finish(
          await resolveReview(user.accountId, user.name, text(payload.reviewId), decision),
        );
      }

      case "draft.generate":
        return finish(
          await generateDraftAction(user.accountId, user.name, {
            workspaceId: text(payload.workspaceId),
            brief: text(payload.brief),
            channel: text(payload.channel),
            tone: text(payload.tone),
          }),
        );

      case "draft.decision":
        return finish(
          await decideDraftAction(
            user.accountId,
            user.name,
            text(payload.draftId),
            text(payload.decision) === "approved" ? "approved" : "changes",
          ),
        );

      case "draft.repurpose":
        return finish(
          repurposeDraftAction(user.accountId, user.name, text(payload.draftId)),
        );

      case "voice": {
        const tonesInput = record(payload.tones);
        const tones: Record<string, number> = {};
        for (const [key, value] of Object.entries(tonesInput)) {
          if (typeof value === "number" && Number.isFinite(value)) tones[key] = value;
        }
        const banned = Array.isArray(payload.banned)
          ? payload.banned.filter((item): item is string => typeof item === "string")
          : [];
        return finish(
          updateVoiceAction(user.accountId, user.name, {
            tones,
            banned,
            readingLevel: text(payload.readingLevel) || undefined,
          }),
        );
      }

      case "knowledge":
        return finish(
          addKnowledgeAction(user.accountId, user.name, {
            title: text(payload.title),
            content: text(payload.content),
          }),
        );

      case "guardrails": {
        const threshold = number(payload.threshold);
        const rules = Array.isArray(payload.rules)
          ? payload.rules
              .map((item) => record(item))
              .filter((item) => typeof item.id === "string")
              .map((item) => ({ id: text(item.id), enabled: item.enabled === true }))
          : undefined;
        const caps = Array.isArray(payload.caps)
          ? payload.caps
              .map((item) => record(item))
              .filter((item) => typeof item.workspaceId === "string")
              .map((item) => ({
                workspaceId: text(item.workspaceId),
                enabled: item.enabled === true,
              }))
          : undefined;
        return finish(
          updateGuardrailsAction(user.accountId, user.name, {
            threshold: Number.isFinite(threshold) ? threshold : undefined,
            pauseEnabled:
              typeof payload.pauseEnabled === "boolean" ? payload.pauseEnabled : undefined,
            rules,
            caps,
          }),
        );
      }

      case "journey.create":
        return finish(
          createJourneyAction(user.accountId, user.name, text(payload.workspaceId)),
        );

      case "journey.status": {
        const status = text(payload.status) === "live" ? "live" : "paused";
        return finish(
          setJourneyStatusAction(
            user.accountId,
            user.name,
            text(payload.journeyId),
            status,
          ),
        );
      }

      case "journey.test": {
        const journeyId = text(payload.journeyId);
        const journey = one<{ name: string; workspace_id: string }>(
          "SELECT name, workspace_id FROM journeys WHERE id = ? AND account_id = ?",
          [journeyId, user.accountId],
        );
        if (!journey) return fail("Journey not found.");
        const contact =
          one<{ id: string }>(
            "SELECT id FROM contacts WHERE account_id = ? AND workspace_id = ? AND enriched = 1 ORDER BY intent DESC LIMIT 1",
            [user.accountId, journey.workspace_id],
          ) ??
          one<{ id: string }>(
            "SELECT id FROM contacts WHERE account_id = ? AND workspace_id = ? ORDER BY intent DESC LIMIT 1",
            [user.accountId, journey.workspace_id],
          );
        if (!contact) return fail("Add a contact to this workspace before a test run.");
        const enrolled = await enrollContact(user.accountId, journeyId, contact.id, {
          testMode: true,
          runNow: true,
          actor: user.name,
        });
        if (!enrolled.ok) return fail(enrolled.error);
        return respond(
          user,
          `${journey.name} test run started · emails are simulated, reviews auto-approved`,
        );
      }

      case "step.add": {
        const stepType = text(payload.nodeType);
        if (!["wait", "send", "agent", "review", "rule"].includes(stepType)) {
          return fail("Choose a valid step type.");
        }
        return finish(
          addStepAction(
            user.accountId,
            user.name,
            text(payload.journeyId),
            stepType as "wait" | "send" | "agent" | "review" | "rule",
          ),
        );
      }

      case "step.update":
        return finish(
          updateStepAction(user.accountId, user.name, text(payload.stepId), {
            title: text(payload.title) || undefined,
            detail: text(payload.detail) || undefined,
            config: Object.keys(record(payload.config)).length > 0
              ? (record(payload.config) as StepConfig)
              : undefined,
          }),
        );

      case "brand.analyze":
        return finish(
          await analyzeBrand(user.accountId, user.name, text(payload.website)),
        );

      case "autopilot.save":
        return finish(
          saveAutopilot(user.accountId, user.name, {
            enabled: typeof payload.enabled === "boolean" ? payload.enabled : undefined,
            postsPerWeek: number(payload.postsPerWeek),
            requireApproval:
              typeof payload.requireApproval === "boolean" ? payload.requireApproval : undefined,
            workspaceId: text(payload.workspaceId) || undefined,
          }),
        );

      case "autopilot.approveAll":
        return finish(approveAllPending(user.accountId, user.name));

      case "autopilot.run":
        return finish(await runAutopilot(user.accountId, user.name, { force: true }));

      case "slot.add":
        return finish(
          addSlot(user.accountId, user.name, {
            platform: text(payload.platform),
            weekday: number(payload.weekday),
            hour: number(payload.hour),
          }),
        );

      case "slot.remove":
        return finish(removeSlot(user.accountId, user.name, text(payload.slotId)));

      case "social.approve":
        return finish(approvePost(user.accountId, user.name, text(payload.postId)));

      case "social.discard":
        return finish(discardPost(user.accountId, user.name, text(payload.postId)));

      case "social.research":
        return finish(
          await runResearch(user.accountId, user.name, text(payload.workspaceId) || undefined),
        );

      case "social.draft":
        return finish(
          await composeSocialPosts(
            user.accountId,
            user.name,
            text(payload.researchId),
            text(payload.workspaceId) || undefined,
          ),
        );

      case "social.render":
        return finish(
          await renderSocialVideoAction(user.accountId, user.name, text(payload.postId)),
        );

      case "social.card":
        return finish(renderSocialCard(user.accountId, user.name, text(payload.postId)));

      case "social.schedule":
        return finish(
          scheduleSocialPost(user.accountId, user.name, text(payload.postId), text(payload.when)),
        );

      case "social.publish":
        return finish(
          await publishSocialPost(user.accountId, user.name, text(payload.postId)),
        );

      case "social.connect":
        return finish(
          connectSocialAccount(user.accountId, user.name, {
            platform: text(payload.platform),
            handle: text(payload.handle),
            externalId: text(payload.externalId),
            token: text(payload.token),
          }),
        );

      case "social.disconnect":
        return finish(
          disconnectSocialAccount(user.accountId, user.name, text(payload.platform)),
        );

      case "sync":
        return finish(recordSyncAction(user.accountId, user.name));

      case "rotate":
        return finish(
          rotateApiKeyAction(user.accountId, user.name, text(payload.workspaceId)),
        );

      default:
        return fail("Unknown action.");
    }
  } catch (error) {
    console.error("Action failed", type, error);
    return fail("Something went wrong. Nothing was saved.", 500);
  }
}
