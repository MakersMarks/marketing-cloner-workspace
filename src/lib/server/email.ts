type Delivery = { status: "sent" | "failed" | "simulated"; provider: string };

export async function deliverEmail(to: string, subject: string, body: string): Promise<Delivery> {
  const apiKey = process.env.EMAIL_API_KEY;
  if (!apiKey) {
    return { status: "simulated", provider: "outbox" };
  }

  try {
    const response = await fetch("https://api.resend.com/emails", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        from: process.env.EMAIL_FROM ?? "Marketing AI <onboarding@resend.dev>",
        to: [to],
        subject,
        text: body,
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!response.ok) return { status: "failed", provider: "resend" };
    return { status: "sent", provider: "resend" };
  } catch {
    return { status: "failed", provider: "resend" };
  }
}

export function deliveryProvider(): string {
  return process.env.EMAIL_API_KEY ? "resend" : "outbox";
}
