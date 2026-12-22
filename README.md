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

Pages publishes the built site and the category function. The AI binding lives in [wrangler.jsonc](wrangler.jsonc). Configure the same random secret named `TANDEM_CATEGORY_KEY` in the Supabase Edge Function secrets and Cloudflare Pages production secrets. Keep it out of the browser and phones. When deploying to another domain, update the category endpoint in [the Edge Function](supabase/functions/record-expense/index.ts) before deploying it. The website has a public sign-in screen. Database access requires a signed-in household member. For a new deployment address, adjust the auth site URL in supabase/config.toml, check the config diff, and push only the intended auth changes.

## Pair each iPhone

Sign into Tandem on that member's phone. In **Settings**, copy the upload address and generate a token. Copy the Authorization header while it is visible. Replacing or revoking a token disconnects the old shortcut. Do not share a configured shortcut.

### One shortcut for UPI receipts

1. Open **Settings → iPhone shortcut → Set up UPI capture**. Duplicate your existing shortcut before changing it. Keep your upload address and Authorization header.
2. Use **Get Current App**. Set **If** to **Any** of the UPI apps you use. Keep **Open App** for your preferred app in **Otherwise**. Capture only a successful outgoing receipt. Never capture a PIN screen.
3. In the capture branch, keep **Take Screenshot** and **Extract Text from Image**. Remove the model call and its dictionary mapping. Add **Match Text** and paste the pattern from Settings. **Combine Text** joins the matches with new lines. Stop if the result is empty.
4. Test with **Quick Look** before uploading. Verify the filtered text contains the payment details without sender information, UPI addresses or account digits. Send only **Combined Text**. Never send the screenshot or full OCR.
5. In **Get Contents of URL**, POST JSON with one Text field `receipt_text` set to **Combined Text**. The phone token identifies the payer. If two accounts share a bank, the shortcut may also send a configured `account_label` such as Secondary after matching masked digits locally. Missing accounts go to Review.
6. Read `message` with **Get Dictionary Value** and pass it to **Show Notification**. Only `saved` and `review` create entries. A retry with the same UPI reference cannot add a second expense. A conflicting amount or payer flags the existing entry for review.

The parser recognises English receipt fields in any order. It requires a successful outgoing payment, one amount, a full date and time in India, and a labelled 12-digit UPI reference. Numeric dates use day first or ISO format. It checks amount words when present. Use manual entry for unsupported layouts, ambiguous details and missing references. Check the first receipts from each app against its history.

Saved merchant rules take priority. Only unfamiliar payee names eligible for categorisation can reach Cloudflare Workers AI, including personal names. A disagreement with the receipt hint, no hint, or an unavailable model sends the expense to Review. Earlier shortcuts with structured JSON still work at the same address.

## Verify

```sh
npm test
npm run test:ui
npm run build
npx deno check --no-lock --node-modules-dir=manual supabase/functions/record-expense/index.ts
```

The database tests exercise the real migration with local roles. The HTTP tests connect the receipt handler to the local database. Browser tests use Chrome and an isolated demo on port 5194. None of these checks send data to a hosted project. After deployment, verify real logins, token revocation and the first receipt from each phone before relying on the totals.
