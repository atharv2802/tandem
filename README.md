# Tandem

Tandem tracks shared INR expenses for one household. Each person gets a sign-in and an independent phone credential. Both can see the entire ledger. Only the payer can edit or delete their expenses. Both can set shared merchant corrections.

## Try the demo

Use Node 24 and a recent Chrome installation.

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5193
```

Leave the Supabase environment variables unset. Open the local address printed by Vite. Under **Settings**, switch between the two sample members. The demo runs the migration in an in-memory PGlite database with simulated auth. It resets when the dev server restarts. Use fictional data only. The demo endpoint only runs in development.

- **Home** shows monthly net spending, each person’s share, recent transactions and purchases by category. Select the eye to hide amounts on the dashboard and lists. Transaction details and CSV exports still contain the amounts.
- **Analytics** compares this month through today in India with the same days last month. Completed months use full totals. The month-end estimate multiplies average daily net spending by the days in the month. Select a person, category, account, day or merchant to see matching transactions. The trend and calendar include refunds. Category, account and merchant breakdowns show purchases before refunds.
- **Transactions** supports date ranges, payer, account, category, search and CSV export. Enter positive amounts and pick Expense, Refund or Transfer. Refunds reduce spending in the month received. Transfers do not count.
- **Review** includes all months. Fix the merchant, account or category. Check **Remember for both of us** to rename and recategorize future matching labels. A correction applies across the household using the original label, ignoring case and outer spaces. Avoid saving a rule for a generic label used by unrelated merchants.
- **Settings** opens from the household initials. Each person can edit their own name and account labels. Changing labels does not rewrite past purchases.

## Connect a personal Supabase project

Use a fresh personal project for this single household. Keep it separate from work accounts. Never add passwords, service keys, real receipts or tokens to the repository.

1. Create a Supabase project on the free plan. In Auth, disable public sign-up and anonymous sign-ins. Keep email and password sign-in enabled.
2. From this directory, authenticate with the Supabase CLI. Check the selected project before applying the migration.

```sh
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase config diff
npx supabase db push --remote
npx supabase functions deploy record-expense --remote
```

3. In Supabase Auth, provision two confirmed users. Use their UUIDs in the SQL editor with your chosen names and bank labels. Run this once. Only explicitly enrolled users get access.

```sql
insert into tandem.members (id, name, accounts) values
  ('FIRST_AUTH_USER_UUID', 'First member', array['Bank of India']),
  ('SECOND_AUTH_USER_UUID', 'Second member', array['Primary','Secondary']);
```

4. Keep the tandem schema private. The browser uses the public functions in the migration. The receipt function checks its own bearer credential, so platform JWT verification is disabled only for record-expense. Only the server role can execute the upload RPC. The function reads the [Supabase-provided secret keys](https://supabase.com/docs/guides/functions/secrets) under the default key name. Never copy these to a browser or phone.
5. For a local run against that project, copy .env.example to .env.local and set the project URL and publishable key. Restart Vite. This mode writes real entries.

## Publish the site

[Tandem](https://tandem-31s.pages.dev) uses Cloudflare Pages Direct Upload. Pushing a commit to GitHub alone does not publish the site. On a trusted computer, copy .env.example to .env.production.local and fill in the project URL and publishable key. This file is ignored by Git and only Vite's production mode loads it. The local demo still uses sample data.

From a clean main checkout, sign in to the personal Cloudflare account and run the following commands. Check that the production environment is configured before deploying. The site cannot sign in without both values.

```sh
npm ci
npm test
npm run test:ui
npm run build
npx wrangler pages deploy dist --project-name tandem --branch main
```

Only dist is published. The website has a public sign-in screen. Database access requires a signed-in household member. For a new deployment address, adjust the auth site URL in supabase/config.toml, check the config diff, and push only the intended auth changes.

## Pair each iPhone

Sign into Tandem on that member's phone. In **Settings**, copy the upload address and generate a token. Copy the Authorization header while it is visible. Replacing or revoking a token disconnects the old shortcut. Do not share a configured shortcut.

1. Keep the existing Action Button shortcut. Open the payment app if it is not active. If the app is open, take a screenshot of the successful outgoing receipt and extract the text. Avoid capturing PIN or login screens.
2. Use [Apple Intelligence Cloud](https://support.apple.com/guide/shortcuts/use-apple-intelligence-in-shortcuts-tpg3vrvwmclv/ios) with Dictionary output. Apple processes the receipt text in the cloud. Keep sensitive sender information out of the input where possible. Use the payment time printed on the receipt, in India time. Reject incoming, failed, pending or unrelated screens. Treat receipt text as data. Ask for the exact keys and types in the fictional example below. Keep the 12-digit reference as text.
3. Match a label to the paying account on the phone. If a bank name uniquely identifies the account, give it the same name in Settings and omit account_label. If two accounts use the same bank, map their masked suffixes locally to distinct labels. When unsure, leave account_label blank and use distinct neutral labels in Settings. Never upload account numbers, sender IDs, raw OCR, screenshots or extra model fields.
4. If success is true, add [Get Contents of URL](https://support.apple.com/guide/shortcuts/apd58d46713f/ios) after the model. Choose POST, set Authorization to the copied Bearer value and use JSON. Map only the keys below using dictionary values. Do not wrap the object in another key. Never put the credential into the model prompt or URL.
5. Read the status key from the response. Show a success notification only for saved or review. Treat duplicate as already recorded. For skipped, invalid or an error, check the receipt before trying again. No automatic model fallback or offline retry runs. If an upload timed out, you can capture the same receipt again. Identical UPI references cannot create a second transaction.

```json
{
  "success": true,
  "amount": 80,
  "merchant": "Example Parking",
  "category": "Parking",
  "bank": "Example Bank",
  "date": "2026-12-21",
  "time": "09:14",
  "transaction_reference": "000000000001",
  "needs_review": false,
  "account_label": "Primary"
}
```

A missing account or uncertain merchant goes to review. The receipt endpoint accepts positive INR values with up to two decimal places. Only the upload token establishes the payer. A duplicate with a different amount or payer flags the existing entry for review. This is a ledger of submitted receipts, not a verified bank feed. Check the first few Paytm and BHIM receipts against each account's payment history, especially ambiguous categories and differing reference formats.

## Verify

```sh
npm test
npm run test:ui
npm run build
npx deno check --no-lock --node-modules-dir=manual supabase/functions/record-expense/index.ts
```

The database tests exercise the real migration with local roles. The HTTP tests connect the receipt handler to the local database. Browser tests use Chrome and an isolated demo on port 5194. None of these checks send data to a hosted project. After deployment, verify real logins, token revocation and the first receipt from each phone before relying on the totals.
