# 08 — An admin that runs itself, a site in our own identity

Owner request, 2026-12-28: the admin is scattered; it should be easy, smart and automatic, so the
owner enters only when needed. The customer site should look professional and be unmistakably ours.

## What was wrong (seen in the running site)

- Admin: ten equal links in one row, a home page with four counters and raw words (`auth_failed`,
  `requests / 24h`), a sign-out button named "الإدارة", keys and providers on two pages, every form
  always open. The marketplace scrolls sideways.
- Site: visitors read raw keys (`docs.authBody`, `download.verifyBody`), the product picture names
  other companies' models, copy promises "the real model behind every name", and half the hero is empty.

## Admin

1. **Frame.** An ink side strip with one cyan line beside the paper page: the split D of the mark.
   Four groups: Home · Customers (users, payments) · Selling (plans and prices, models) ·
   Running (source and keys, app releases, marketplace, log). A count sits on a link only when
   something there waits for the owner.
2. **Home answers three questions.** What needs me? How is it going? What is running by itself?
   With nothing waiting it says so and that is the whole message.
3. **One place per thing.** Keys live inside their provider. Forms open when asked for. Raw catalogue,
   manual release entry and provider addresses are under "Advanced".

### Jobs that run by themselves (`automations` table, `apps/web/src/lib/automation`)

| Job | Every | Default | Does |
|---|---|---|---|
| `models` | 1 h | on | OpenCode list: free models to all plans, new paid ones wait, removed ones leave |
| `rates` | 12 h | on | exchange rates |
| `payments` | 30 min | on | closes unpaid requests past their time |
| `releases` | 1 h | on | notices a new app build on GitHub |
| `release_publish` | with `releases` | **off** | publishes that build to customers |
| `reminders` | 6 h | **off** | emails a paying customer once, 3 days before the end |
| `alerts` | 10 min | on | tells the owner's phone about a new thing that needs them, once |

Jobs that reach customers start off: the owner's rule is that nothing is published without their word.
A run is claimed in the database first, so two servers never do the same job twice.

## Site

- The line between Arabic (right) and code (left) is the brand. It becomes the structure of the home
  page: the hero is split by the cyan stem, the request on one side, the change it makes on the other.
- Real pictures of the app, not drawings of it. Only DeepCode model names.
- Copy says only what is true: free models may train on chats, credits running out stops paid models
  only, the installer is not signed.
- A test fails when any message in either language cannot be shown.

## Not in this change

Base plan prices, turning on prices by country, a payment method for Yemen and Saudi Arabia:
these wait for the owner's decision.
