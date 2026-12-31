// Supabase "Send SMS Hook" for Sokhna Hub.
//
// Supabase calls this endpoint with the OTP it just generated; this function
// delivers it. Two providers sit behind one switch so the sender can be swapped
// without touching the site or the database:
//
//   SMS_PROVIDER=whatsapp  Meta WhatsApp Cloud API, authentication template
//   SMS_PROVIDER=http      any plain HTTP SMS API (local Egyptian aggregator)
//
// Nothing here runs until the hook is configured in the Supabase dashboard.
// No secret is stored in this file; everything comes from function secrets.

const encoder = new TextEncoder();

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

function need(name: string): string {
  const v = Deno.env.get(name);
  if (!v) throw new Error(`missing secret: ${name}`);
  return v;
}

/** Standard-webhooks signature check, same scheme Supabase uses for auth hooks. */
async function signatureOk(req: Request, raw: string, secret: string): Promise<boolean> {
  const id = req.headers.get("webhook-id") ?? "";
  const ts = req.headers.get("webhook-timestamp") ?? "";
  const header = req.headers.get("webhook-signature") ?? "";
  if (!id || !ts || !header) return false;

  const age = Math.abs(Date.now() / 1000 - Number(ts));
  if (!Number.isFinite(age) || age > 300) return false;

  const b64 = secret.startsWith("v1,") ? secret.slice(3) : secret;
  let keyBytes: Uint8Array;
  try {
    keyBytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  } catch {
    return false;
  }
  const key = await crypto.subtle.importKey(
    "raw",
    keyBytes,
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const mac = new Uint8Array(
    await crypto.subtle.sign("HMAC", key, encoder.encode(`${id}.${ts}.${raw}`)),
  );
  const expected = btoa(String.fromCharCode(...mac));
  return header
    .split(" ")
    .map((part) => part.split(",")[1])
    .some((sig) => sig === expected);
}

async function sendWhatsApp(phone: string, otp: string): Promise<void> {
  const token = need("META_WA_TOKEN");
  const phoneId = need("META_PHONE_NUMBER_ID");
  const template = Deno.env.get("META_TEMPLATE_NAME") ?? "sokhna_hub_code";
  const lang = Deno.env.get("META_TEMPLATE_LANG") ?? "ar";
  const version = Deno.env.get("META_API_VERSION") ?? "v21.0";

  const body = {
    messaging_product: "whatsapp",
    to: phone.replace(/^\+/, ""),
    type: "template",
    template: {
      name: template,
      language: { code: lang },
      components: [
        { type: "body", parameters: [{ type: "text", text: otp }] },
        // copy-code button; drop this component if the template has no button
        { type: "button", sub_type: "url", index: "0", parameters: [{ type: "text", text: otp }] },
      ],
    },
  };

  const res = await fetch(`https://graph.facebook.com/${version}/${phoneId}/messages`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) throw new Error(`whatsapp ${res.status} ${await res.text()}`);
}

async function sendHttp(phone: string, otp: string): Promise<void> {
  const url = need("SMS_HTTP_URL");
  const method = (Deno.env.get("SMS_HTTP_METHOD") ?? "POST").toUpperCase();

  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const extra = Deno.env.get("SMS_HTTP_HEADERS");
  if (extra) Object.assign(headers, JSON.parse(extra) as Record<string, string>);

  const template = Deno.env.get("SMS_HTTP_BODY") ?? '{"to":"{{phone}}","message":"{{otp}}"}';
  const body = template.replaceAll("{{phone}}", phone).replaceAll("{{otp}}", otp);

  const res = await fetch(url, {
    method,
    headers,
    body: method === "GET" ? undefined : body,
  });
  if (!res.ok) throw new Error(`http-sms ${res.status} ${await res.text()}`);
}

Deno.serve(async (req: Request) => {
  if (req.method !== "POST") return json({ error: "method not allowed" }, 405);

  const raw = await req.text();

  const secret = Deno.env.get("SEND_SMS_HOOK_SECRET");
  if (secret) {
    if (!(await signatureOk(req, raw, secret))) {
      return json({ error: "bad signature" }, 401);
    }
  }

  let payload: { user?: { phone?: string }; sms?: { otp?: string } };
  try {
    payload = JSON.parse(raw);
  } catch {
    return json({ error: "bad json" }, 400);
  }

  const phone = payload.user?.phone;
  const otp = payload.sms?.otp;
  if (!phone || !otp) return json({ error: "missing phone or otp" }, 400);

  const provider = (Deno.env.get("SMS_PROVIDER") ?? "whatsapp").toLowerCase();
  try {
    if (provider === "whatsapp") await sendWhatsApp(phone, otp);
    else if (provider === "http") await sendHttp(phone, otp);
    else throw new Error(`unknown SMS_PROVIDER: ${provider}`);
  } catch (err) {
    console.error("send-sms-hook failed", provider, String(err));
    return json({ error: "send failed" }, 500);
  }

  return json({});
});
