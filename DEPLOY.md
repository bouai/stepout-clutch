# Deploying StepOut

Puts the API on Render so the app works away from the laptop's Wi-Fi.

## 1. Create the server

1. Sign up at https://render.com (the free plan is enough).
2. **New > Blueprint**, then connect this repository. Render reads `render.yaml`.
3. It asks for `RESEND_API_KEY` and `EMAIL_SENDER`. Leave both blank for now.
4. **Apply**, and wait for `stepout-api` to say **Live**.
5. Open `https://<the address Render shows>/health`. It should say
   `{"status":"ok"}`.

Tables are created on first start, and later changes migrate themselves.

## 2. Build an app that uses it

`EXPO_PUBLIC_API_URL` is baked in when the app is built, so set it first. In
`app/eas.json`, put the address from step 1 in the `preview` profile, then:

```bash
cd app
npx eas-cli build --profile preview --platform android
```

This build does not need Metro or the laptop. It replaces the development app on
the phone, and starts with a new account because it talks to a new server.

## 3. Email sign-in (optional)

Guests work without this. To let someone keep trips across phones:

1. Create a key at https://resend.com.
2. On Render, set `RESEND_API_KEY`, and `EMAIL_SENDER` to the "from" address.
   Without your own verified domain, use `StepOut <onboarding@resend.dev>`,
   which only delivers to the address you signed up to Resend with.

## What the free plan costs you

- The server sleeps when idle. The first request after that takes about a
  minute, and the app may show "Can't reach StepOut". Try again.
- The free database is deleted after 30 days. Move it to a paid plan before
  trusting it with trips you care about.
