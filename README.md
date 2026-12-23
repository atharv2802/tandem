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

Pages publishes the built site, the category function, and the vision function. Enable Llama 3.2 11B Vision Instruct in Workers AI for the same account. The AI binding lives in [wrangler.jsonc](wrangler.jsonc). Configure the same random secret named `TANDEM_CATEGORY_KEY` in the Supabase Edge Function secrets and Cloudflare Pages production secrets. Keep it out of the browser and phones. When deploying to another domain, update the category endpoint in [the Edge Function](supabase/functions/record-expense/index.ts) before deploying it. The website has a public sign-in screen. Database access requires a signed-in household member. For a new deployment address, adjust the auth site URL in supabase/config.toml, check the config diff, and push only the intended auth changes.

## Pair each iPhone

Sign in to [Tandem](https://tandem-31s.pages.dev/) with the payer’s own account. Tap the household initials, then open **iPhone shortcut → Set up UPI capture**. Each person pairs their own phone.

1. In **Shortcuts**, tap **+** and name the shortcut **Save to Tandem**. Add **Get Current App** and **If**. Set **Current App is** to your UPI app. For multiple apps, add one condition per app and select **Any**.
2. Place steps 3 to 6 inside **If**. Remove **Otherwise** to do nothing outside your selected apps. To launch a preferred app instead, add **Open App** inside **Otherwise**.
3. Add **Take Screenshot**, then **Extract Text from Image**. Select the screenshot as the input. Add **Base64 Encode** and select the original **Screenshot** variable as its input. Expand the action and set **Line Breaks** to **None**.
4. Copy the **Upload address** from Tandem. Add **Get Contents of URL**, paste the address and set the method to **POST**. Under **Headers**, add `Authorization`. In Tandem, tap **Create token → Copy header**. Paste the complete value into the header. It includes `Bearer` and is shown only once. Keep the token and configured shortcut private.
5. Set **Request Body** to **JSON**. Add two **Text** fields. Use **Select Variable** to set `receipt_text` to the output of **Extract Text from Image** and `receipt_image` to the output of **Base64 Encode**.
6. Add **Get Dictionary Value**. Use `message` as the key and the output of **Get Contents of URL** as the dictionary. Add **Show Notification** with that dictionary value as the text.
7. Save the shortcut. In iPhone **Settings → Action Button**, swipe to **Shortcut**, tap **Choose a Shortcut** and select **Save to Tandem**.

Hide notifications. Never capture a PIN, OTP, or sign-in screen. After the payment succeeds, press and hold the Action Button on the receipt. Allow the requested permissions and check the notification against **Transactions**.

If the screen shows **Paid Successfully** with a date, time, and four reference digits, you can capture it without expanding the details. Tandem accepts dates without a year for today and yesterday in India. Check the amount and merchant in **Needs review**. For older payments, open a receipt that includes the year and full reference.

Only `saved` and `review` create entries. The editor and CSV show one **Reference No.** Tandem uses the printed UTR, UPI reference or transaction ID. If both a bank reference and an app ID appear, Tandem can recognize a repeat upload by either one across the household. For a partial reference, it compares the payer, payment minute, and last four digits. A matching expanded receipt with the same amount adds the full reference to the existing entry. A different amount flags the entry for review. Two payments from the same person in the same minute can share a reference ending. Check the ledger if you see an unexpected duplicate notification.

The phone token identifies the payer. If two accounts share a bank, the shortcut may also send a configured `account_label` such as Secondary after matching masked digits locally. If Tandem cannot identify the account, it leaves the field blank. A missing account alone never sends a payment to Review.

### What leaves the phone

Supabase receives the screenshot and extracted text. Both can include names, account details, and notifications. The Edge Function authenticates the phone before reading the upload. It accepts PNG or JPEG screenshots, up to 5 MiB for the whole JSON request and 16 KiB for the extracted text. For a large screenshot, add **Convert Image** to JPEG before **Base64 Encode**. Use the original screenshot for text extraction.

Tandem may send both inputs to Cloudflare Workers AI. Tandem processes them in memory and stores only structured expense details. To send text alone, omit `receipt_image`. In that mode, Cloudflare may receive a filtered payee name or description.

For screenshot uploads, Vision reads the payment status, direction, amount, recipient, date and time before Tandem saves the expense. Tandem checks those details against the receipt text and uses the printed reference and account information. It ignores bank branding in the footer. If Vision returns an unreadable response, Tandem retries once. If the payment still cannot be verified, open the full receipt or add the expense manually.

Wait for the save notification before locking the phone. For an uncategorized payment, Tandem can check the payee and suggest a category in the background. AI cannot change the amount, reference, date, time, account, or payer of a saved expense. If the check fails, the expense stays in **Needs review**. Your corrections take priority.

## Verify

```sh
npm test
npm run test:ui
npm run build
npx deno check --no-lock --node-modules-dir=manual supabase/functions/record-expense/index.ts
```

The database tests exercise the real migration with local roles. The HTTP tests connect the receipt handler to the local database. Browser tests use Chrome and an isolated demo on port 5194. None of these checks send data to a hosted project. After deployment, verify real logins, token revocation and the first receipt from each phone before relying on the totals.
