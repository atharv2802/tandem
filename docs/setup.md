# Set up Tandem

Tandem tracks shared INR expenses for one household. Each person gets a sign-in and an independent phone credential. Both can see the entire ledger. Only the payer can edit or delete their expenses. Both can set shared merchant corrections.

The [public demo](https://tandem-31s.pages.dev/demo/) runs in memory with a fictional household. Edits reset on refresh. It simulates retries, disables phone uploads and has no connection to the household database.

## Run locally

Use Node 24 and a recent Chrome installation.

```sh
npm ci
npm run dev -- --host 127.0.0.1 --port 5193
```

Leave the Supabase environment variables unset. Open the local address printed by Vite. Under **Settings**, switch between the two sample members. The demo runs the migration in an in-memory PGlite database with simulated auth. It resets when the dev server restarts. Use fictional data only. The demo endpoint only runs in development.

- **Home** shows monthly net spending, each person’s share, recent transactions and purchases by category. The pair stand at today’s date on the road. In dark mode, each star in the line above them is one day, and a higher star means more spent. Tap the pair to hear a fact about the month. **Looking ahead** lists bills still to come, payments worth a second look, and from day 5, where the month is heading. A bill is a shop you paid once a month, within the same week, in at least two of the last three months. Utilities and subscriptions may vary in amount. Other bills must stay within 10%. A second look means the same shop and amount twice in one day (from ₹100, except transport and parking), or a bill more than 30% above usual. **It’s fine** hides that one on this phone. Select the eye to hide amounts on the dashboard and lists. Transaction details and CSV exports still contain the amounts.
- **Analytics** compares this month through today in India with the same days last month. Completed months use full totals. The month-end estimate takes everyday spending at its daily pace so far, then adds each monthly bill once, paid or still to come. Select a person, category, account, day or merchant to see matching transactions. The trend and calendar include refunds. Category, account and merchant breakdowns show purchases before refunds.
- **Transactions** supports date ranges, payer, account, category, search and CSV export. Enter positive amounts and pick Expense, Refund or Transfer. Refunds reduce spending in the month received. Transfers do not count.
- **Savings** is filled in by hand and never counts as spending. **Add savings** takes the amount, date, where it went and an optional goal. **Already saved** is for money you had before Tandem, and joins the total but not the month. **Taken out** lowers the total. Only the saver can change an entry. Either person can change a goal, and deleting one keeps its savings. To move a payment here, open it and choose **This was savings**. It stays in Transactions as a Transfer.
- **Review** includes all months. **Failed to record** holds receipts outside your totals. Open one to view the image, correct the details, retry or discard it. **Needs confirmation** holds recorded payments that already count. Fix the merchant, account or category. **Remember for both of us** renames and recategorizes future matching labels. It starts checked for a new merchant, in both lists. Clear it for a one-off payment. A correction applies across the household using the original label. Case, spaces and punctuation do not matter, and `&` matches "and", so `FRESH_BREAD` and `Fresh Bread` are one shop. Avoid saving a rule for a generic label used by unrelated merchants.
- **Settings** opens from the household initials. Each person can edit their own name and account labels. Changing labels does not rewrite past purchases. **When … pays** turns the notification off or on for one phone. It starts on in the Home Screen app.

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

[Tandem](https://tandem-31s.pages.dev) uses Cloudflare Pages Direct Upload. In this repository, [GitHub Actions](../.github/workflows/ci.yml) publishes it:

1. A change reaches main, and every check passes.
2. The run compares main with the last published version. It skips publishing when the website is unchanged. It shows a warning when files in `supabase/` changed. Apply those by hand first.
3. The owner opens the run and approves the `production` step. The site is then built, published and checked.

To publish the current main again, choose **Run workflow** on the CI/CD page. To undo a release, roll back to an earlier deployment in the Cloudflare dashboard. The `production` environment on GitHub accepts only main. It holds the three `VITE_` values as variables, and `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID` as secrets. The token needs only the Cloudflare Pages edit permission. GitHub has no key to Supabase.

To publish your own copy by hand, use a trusted computer. There, copy .env.example to .env.production.local and fill in the project URL and publishable key. This file is ignored by Git and only Vite's production mode loads it. The local demo still uses sample data.

From a clean main checkout, sign in to the personal Cloudflare account and run the following commands. Check that the production environment is configured before deploying. The site cannot sign in without both values.

```sh
npm ci
npm test
npm run test:ui
npm run build
npx wrangler pages deploy dist --project-name tandem --branch main
```

The build creates the main app and a separate static demo under `dist/demo/`. Pages publishes both along with the category and vision functions. Enable Llama 3.2 11B Vision Instruct in Workers AI for the same account. The AI binding lives in [wrangler.jsonc](../wrangler.jsonc). Configure the same random secret named `TANDEM_CATEGORY_KEY` in the Supabase Edge Function secrets and Cloudflare Pages production secrets. Keep it out of the browser and phones. When deploying to another domain, update the AI endpoints and retry origin in [the Edge Function](../supabase/functions/record-expense/index.ts) before deploying it. The website has a public sign-in screen. Database access requires a signed-in household member. For a new deployment address, adjust the auth site URL in supabase/config.toml, check the config diff, and push only the intended auth changes.

Notifications are optional. To turn them on, create one pair of keys with `npx web-push generate-vapid-keys --json`. Save the complete JSON as an Edge Function secret named `TANDEM_PUSH_KEYS`. Set `VITE_PUSH_KEY` in .env.production.local to the public key only, then build and publish again. When deploying to another domain, update the subject in the Edge Function too.

## Pair each iPhone

Use the signed-in household app. The public demo cannot pair a phone. Each payer needs a separate token, even when both phones use the same UPI app.

### 1. Connect your phone

1. Sign in to Tandem as the person who pays from this phone.
2. Tap the household initials and open **iPhone shortcut**. Keep the **Upload address** handy.
3. In **Shortcuts**, tap **+** and name the shortcut **Save to Tandem**.
4. Add **Get Current App**, then **If**. Set **Current App is** to your UPI app. For several apps, add one condition per app and select **Any**.
5. Remove **Otherwise** to do nothing outside those apps. Keep all the actions below inside **If**, above **End If**.

### 2. Build the capture flow

<img src="shortcut.png" width="476" alt="Shortcut actions and their inputs in order, from Get Current App to End If">

1. Add **Take Screenshot**.
2. Add **Extract Text from Image** and choose **Screenshot** as the image.
3. Add **Base64 Encode**. Tap its input, choose **Select Variable**, and select the original **Screenshot** again. Set **Line Breaks** to **None**.
4. Add **Get Contents of URL**. Paste the **Upload address** from Tandem. Expand the action and set **Method** to **POST**.
5. Under **Headers**, add a field called `Authorization`. In Tandem, tap **Create token → Copy header**. Paste the complete value, including `Bearer`, into the field. Keep the configured shortcut private.
6. Set **Request Body** to **JSON**. Add two **Text** fields. Tap each value and use **Select Variable** to choose its source.

| Field | Select the output of | What it contains |
| --- | --- | --- |
| `receipt_text` | **Extract Text from Image** | The words and numbers the phone read |
| `receipt_image` | **Base64 Encode** | The original screenshot encoded as text |

7. Add **Get Dictionary Value**. Enter `message` as the key and choose **Contents of URL** as the dictionary.
8. Add **Show Notification**. Choose **Dictionary Value** as the notification text. Save the shortcut.

### 3. Assign the Action Button and test it

Open **Settings → Action Button** on the iPhone. Swipe to **Shortcut**, tap **Choose a Shortcut**, and select **Save to Tandem**.

Hide notifications before capturing a receipt. Never capture a PIN, OTP, or sign-in screen.

Once a payment is done, keep the receipt visible and hold the Action Button. Your press confirms the payment, so the receipt doesn't need a success banner. Allow the requested permissions. Wait for **Payment captured** before locking your phone. Tandem now has a copy and can finish checking the payment in the background.

### 4. Check the result

| Where it appears | Counts toward spending? | What to do |
| --- | --- | --- |
| **Transactions** | Yes, for expenses | Check the first payment from each phone under the correct payer. |
| **Review → Needs confirmation** | Yes | Check the flagged fields. Correct the existing expense once. |
| **Review → Failed to record** | No | Open **View receipt**. Choose or enter the right amount, then save, retry, or discard. |

A compact receipt with a payment time and the last four reference digits can work without expanding the details. Check the amount in **Needs confirmation**. For receipts without a year, Tandem accepts today and yesterday in India. For older payments, open the dated receipt in your payment history.

Tandem shows one **Reference No.** It uses the UTR, UPI reference, or transaction ID to spot duplicates. If both a bank reference and an app ID appear, either can identify the same payment. A partial reference matches on payer, minute, and final four digits. A conflicting amount flags the existing expense for review.

A missing bank stays blank and never triggers review by itself. If two accounts share a bank, the shortcut can send an optional `account_label` after matching masked digits locally.

### 5. Add Tandem to the Home Screen

1. Open Tandem in Safari and choose **Share → Add to Home Screen**.
2. Open Tandem from the Home Screen and sign in. The iPhone may ask again even if Safari is signed in.
3. Your first tap brings up the iPhone's permission question. Choose **Allow** to hear when the other person pays. To stop, tap the household initials. Under **When … pays**, tap **Turn off on this phone**.

Each payment added by the shortcut sends one notification with the shop and amount to the other person. Expenses typed in by hand, duplicates and failed receipts stay quiet. To keep amounts off the Lock Screen, set **Show Previews** to **When Unlocked** in the iPhone's notification settings for Tandem.

### What leaves the phone

Supabase receives the screenshot and extracted text. Both can include names, account details, and notifications. The Edge Function authenticates the phone before reading the upload. It accepts PNG or JPEG screenshots, up to 5 MiB for the whole JSON request and 16 KiB for the extracted text. For a large screenshot, add **Convert Image** to JPEG before **Base64 Encode**. Use the original screenshot for text extraction.

Tandem refuses text that looks like a PIN, OTP, or sign-in screen before storing anything. This check depends on what the phone can read. Tandem stores all other screenshots and extracted text in a private Supabase table before acknowledging the upload. Members can open a receipt in Review. Only the payer can fix, retry or discard it. A job already accepted can finish after sign-out or token rotation.

Cloudflare Workers AI may receive the screenshot and text. Tandem checks the amount, recipient and timestamp against the receipt. If the receipt mentions a pending, failed or incoming payment, it waits in **Failed to record** for the payer to decide. An unreadable model response gets one retry. If amounts conflict, a manual AI retry can suggest one visible amount. The payer must confirm before it counts. If verification fails, the draft stays in **Failed to record**. After two minutes, an interrupted job becomes available for manual recovery. Resolving, discarding or matching a duplicate removes the receipt and raw text from the active database. Unresolved drafts remain until you act.

The older text-only shortcut processes synchronously without a receipt inbox. In this mode Cloudflare may receive a filtered payee name or description. Neither flow can recover a request that never reaches Tandem.

A notification goes through the push service of the phone's browser, which is Apple on an iPhone. The name, shop and amount are encrypted for that phone.

## Verify

```sh
npm test
npm run test:ui
npm run build
npx deno check --no-lock --node-modules-dir=manual supabase/functions/record-expense/index.ts
```

The database tests exercise the real migration with local roles. The HTTP tests connect the receipt handler to the local database. Browser tests use Chrome and an isolated demo on port 5194. None of these checks send data to a hosted project. After deployment, verify real logins, token revocation and the first receipt from each phone before relying on the totals.
