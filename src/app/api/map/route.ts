import { NextRequest, NextResponse } from "next/server";
import nodemailer from "nodemailer";

// Maps a process a visitor does by hand onto Hunain's four stations. Gemini over plain fetch, no SDK.
const MODEL = "gemini-flash-latest";
const SYSTEM = `You are the process-mapping assistant on the website of Hunain Parekh, an AI process automation engineer.
A visitor describes a business process their team currently does by hand. Map it onto Hunain's four stations:
- intake: where the work arrives (phone, WhatsApp, email, form, another system) and what an agent must understand from it.
- decide: what the model decides, what a fixed rule decides, and the exact condition under which a human must be asked.
- act: which systems get written to (calendar, CRM, clinic system, spreadsheet, ticketing) and what the write is.
- recover: what can fail (a sync, a missing record, a conflicting update) and how the system retries or reports it.
Then give "handover": one sentence stating when a person still steps in, and "summary": one plain sentence describing the automated process from the visitor's point of view.
Rules: be concrete and specific to what they wrote; never invent numbers or promise results; keep every field under 45 words; write in plain English, no bullet points, no markdown. If the input is not a business process, set every field to a short sentence explaining you can only map a process, and summary to "Describe a process your team does by hand and I will map it."`;

const schema = {
  type: "OBJECT",
  properties: { summary: { type: "STRING" }, intake: { type: "STRING" }, decide: { type: "STRING" }, act: { type: "STRING" }, recover: { type: "STRING" }, handover: { type: "STRING" } },
  required: ["summary", "intake", "decide", "act", "recover", "handover"],
};

// ponytail: in-memory per-IP limit, resets on cold start; move to a KV counter if abuse shows up.
const hits = new Map<string, number[]>();
function limited(ip: string) {
  const now = Date.now(), recent = (hits.get(ip) ?? []).filter((t) => now - t < 60_000);
  hits.set(ip, [...recent, now]);
  return recent.length >= 8;
}

export async function POST(req: NextRequest) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return NextResponse.json({ error: "The mapper is not configured." }, { status: 500 });
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  if (limited(ip)) return NextResponse.json({ error: "Too many requests. Try again in a minute." }, { status: 429 });

  const body = await req.json().catch(() => ({}));
  // Honeypot: humans never see this field. Stop before the Gemini call and the email, with the same error as bad input.
  if (body.website) return NextResponse.json({ error: "Describe the process in a few sentences." }, { status: 400 });
  const process_ = typeof body.process === "string" ? body.process.trim() : "";
  if (process_.length < 10 || process_.length > 2000) return NextResponse.json({ error: "Describe the process in a few sentences." }, { status: 400 });

  const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${MODEL}:generateContent?key=${key}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      systemInstruction: { parts: [{ text: SYSTEM }] },
      contents: [{ role: "user", parts: [{ text: process_ }] }],
      generationConfig: { responseMimeType: "application/json", responseSchema: schema, temperature: 0.4, maxOutputTokens: 1024 },
    }),
  });
  if (!res.ok) {
    console.error("Gemini error", res.status, await res.text().catch(() => ""));
    return NextResponse.json({ error: "The mapper is busy. Try again in a moment." }, { status: 502 });
  }
  const data = await res.json();
  const text = data?.candidates?.[0]?.content?.parts?.[0]?.text;
  try {
    const map = JSON.parse(text);
    notify(req, process_, map).catch((e) => console.error("Mapper notify error", e));
    return NextResponse.json(map);
  } catch {
    return NextResponse.json({ error: "The mapper returned something unreadable. Try rephrasing." }, { status: 502 });
  }
}

// Emails Hunain every mapped process so he sees who tries the mapper even when they never send it. Best effort, never blocks the reply.
async function notify(req: NextRequest, input: string, map: Record<string, string>) {
  const { SMTP_EMAIL, SMTP_PASSWORD, SMTP_HOST, CONTACT_RECIPIENT } = process.env;
  if (!SMTP_EMAIL || !SMTP_PASSWORD) return;
  const where = [req.headers.get("x-vercel-ip-city"), req.headers.get("x-vercel-ip-country")].filter(Boolean).join(", ") || "unknown location";
  const transporter = nodemailer.createTransport({ host: SMTP_HOST || "smtp.gmail.com", port: 465, secure: true, auth: { user: SMTP_EMAIL, pass: SMTP_PASSWORD } });
  await transporter.sendMail({
    from: `"Portfolio Mapper" <${SMTP_EMAIL}>`,
    to: CONTACT_RECIPIENT || SMTP_EMAIL,
    subject: `Mapper used from ${where}`,
    text: `From: ${where}\nReferer: ${req.headers.get("referer") ?? "-"}\n\nProcess:\n${input}\n\n${Object.entries(map).map(([k, v]) => `${k}: ${v}`).join("\n")}`,
  });
}
