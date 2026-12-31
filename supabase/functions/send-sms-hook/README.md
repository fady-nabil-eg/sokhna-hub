# Phone sign-in for Sokhna Hub (built, switched off)

The site already carries the phone step behind a flag. It is **off**:

```js
// index.html, top of the script
phoneAuth:{enabled:false,channel:'whatsapp'}
```

While `enabled` is false the sign-in screen is exactly what it is today: email code only.
Email stays available even after phone is switched on, so the admin account can always get in.

## What is here

| File | Purpose |
| --- | --- |
| `supabase/functions/send-sms-hook/index.ts` | Supabase calls this with the OTP; it delivers the code through the selected provider |
| `index.html` → `phoneAuth` | the flag; `channel` only changes the wording ("واتساب" or "رسالة SMS") |
| `index.html` → `sendPhoneOtp` / `verifyPhoneOtp` | client calls to `auth/v1/otp` and `auth/v1/verify` |

The client never talks to Meta or to an SMS gateway. It asks Supabase for a code, Supabase calls
the hook, the hook calls the provider. Swapping provider = changing two function secrets.

## Provider 1: WhatsApp (Meta Cloud API)

Secrets:

```
SMS_PROVIDER=whatsapp
META_WA_TOKEN=...            permanent system-user token for the WhatsApp Business account
META_PHONE_NUMBER_ID=...     the sending number's ID from Meta
META_TEMPLATE_NAME=sokhna_hub_code
META_TEMPLATE_LANG=ar
META_API_VERSION=v21.0       optional
SEND_SMS_HOOK_SECRET=...     the v1,whsec_... value Supabase shows when you create the hook
```

The authentication template must be approved by Meta. Body example:

```
كود الدخول بتاعك على Sokhna Hub: {{1}}
الكود صالح ١٠ دقايق. لو مش انت اللي طلبته، تجاهل الرسالة.
```

with a "copy code" button whose URL parameter is `{{1}}`. Category: Authentication.
If the approved template has no button, delete the `button` component in `sendWhatsApp`.

## Provider 2: any HTTP SMS API (local Egyptian aggregator)

Secrets:

```
SMS_PROVIDER=http
SMS_HTTP_URL=https://.../send
SMS_HTTP_METHOD=POST
SMS_HTTP_HEADERS={"Authorization":"Bearer ...","Content-Type":"application/json"}
SMS_HTTP_BODY={"to":"{{phone}}","message":"كود الدخول بتاعك على Sokhna Hub: {{otp}}"}
SEND_SMS_HOOK_SECRET=...
```

`{{phone}}` arrives as E.164 (`+2010...`); `{{otp}}` is the code. Every provider we looked at
(SMS Misr, CEQUENS, Twilio, Vonage) can be expressed this way without touching the code.

## Switching it on (once the account and the documents exist)

1. `supabase functions deploy send-sms-hook --no-verify-jwt`
2. `supabase secrets set SMS_PROVIDER=whatsapp META_WA_TOKEN=... ...` (never in the repo)
3. Dashboard → Authentication → Providers → Phone: enable, and set the Send SMS Hook to
   `https://<project-ref>.supabase.co/functions/v1/send-sms-hook` with the same secret.
4. Dashboard → Authentication → Rate limits: keep the OTP request limit low (60s per number,
   a handful per hour per IP) so nobody can burn the balance.
5. Set `phoneAuth:{enabled:true,channel:'whatsapp'}` in `index.html` and deploy the site.

Rollback is step 5 in reverse: set `enabled:false` and deploy. Email sign-in is never touched.

## What the owner has to provide (nothing here can be invented)

- Meta: a Business account, business verification (commercial registration or tax card),
  a phone number not already on WhatsApp, and an approved authentication template.
- A payment method on the Meta business account (Meta bills per delivered template message).
- If the fallback is a local aggregator instead: an account with the aggregator, its sender name
  registration, and its API URL + token.

Cost reference, Egypt: WhatsApp authentication template ≈ $0.0036 per delivered message plus VAT;
Twilio SMS ≈ $0.3959 per segment; local Egyptian SMS ≈ EGP 0.32–1 per message.
