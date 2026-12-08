type Delivery = { status: "sent" | "failed" | "simulated"; provider: string };

type Sender = { email: string; name?: string };

function parseSender(raw: string): Sender {
  const trimmed = raw.trim();
  const match = trimmed.match(/^\s*(.*?)\s*<([^>]+)>\s*$/);
  if (match) {
    return { name: match[1] || undefined, email: match[2].trim() };
  }
  // Tolerate "Name address@example.com" without the angle brackets.
  const bare = trimmed.match(/\S+@\S+/);
  if (bare) {
    const name = trimmed.replace(bare[0], "").trim();
    return { name: name || undefined, email: bare[0] };
  }
  return { email: trimmed };
}

function escapeHtml(value: string) {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#039;");
}

async function deliverWithBrevo(
  apiKey: string,
  from: string,
  to: string,
  subject: string,
  body: string,
): Promise<Delivery> {
  const sender = parseSender(from);
  try {
    const response = await fetch("https://api.brevo.com/v3/smtp/email", {
      method: "POST",
      headers: {
        "api-key": apiKey,
        accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        sender,
        to: [{ email: to }],
        subject,
        textContent: body,
        htmlContent: `<div style="white-space:pre-wrap;font-family:system-ui,sans-serif;line-height:1.6">${escapeHtml(
          body,
        )}</div>`,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      let reason = "";
      try {
        const body = (await response.json()) as { message?: string; code?: string };
        reason = ` ${body.code ?? ""} ${body.message ?? ""}`.trimEnd();
      } catch {
        // Keep the status when the error body is not JSON.
      }
      console.warn(`Brevo rejected the message: ${response.status}${reason ? ` · ${reason}` : ""}`);
      return { status: "failed", provider: "brevo" };
    }
    return { status: "sent", provider: "brevo" };
  } catch (error) {
    console.warn("Brevo request failed:", error instanceof Error ? error.message : "unknown error");
    return { status: "failed", provider: "brevo" };
  }
}

async function deliverWithResend(
  apiKey: string,
  from: string,
  to: string,
  subject: string,
  body: string,
): Promise<Delivery> {
  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from,
        to: [to],
        subject,
        text: body,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) {
      console.warn(`Resend rejected the message: ${response.status}`);
      return { status: "failed", provider: "resend" };
    }
    return { status: "sent", provider: "resend" };
  } catch (error) {
    console.warn("Resend request failed:", error instanceof Error ? error.message : "unknown error");
    return { status: "failed", provider: "resend" };
  }
}

export async function deliverEmail(to: string, subject: string, body: string): Promise<Delivery> {
  const brevoKey = process.env.BREVO_API_KEY;
  const from =
    process.env.EMAIL_FROM ||
    (brevoKey ? "Marketing AI <hello@example.com>" : "Marketing AI <onboarding@resend.dev>");
  if (brevoKey) {
    return deliverWithBrevo(brevoKey, from, to, subject, body);
  }

  const resendKey = process.env.EMAIL_API_KEY;
  if (resendKey) {
    return deliverWithResend(resendKey, from, to, subject, body);
  }

  return { status: "simulated", provider: "outbox" };
}

export function deliveryProvider(): string {
  if (process.env.BREVO_API_KEY) return "brevo";
  if (process.env.EMAIL_API_KEY) return "resend";
  return "outbox";
}
