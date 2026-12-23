# Tandem 🌱

A little expense tracker for two. Hold the Action Button after a UPI payment and Tandem adds the receipt to your shared household. See who paid, what you spent, which bills are still to come, and where the month is heading. Keep your savings beside it, and watch the pair ride closer to each goal.

A sprout and a bunny ride a tandem through the month. Their spot on the road is today's date, and every page is a stop along the way. When a payment arrives, its receipt drops into their basket. At the foot of each page, an owl is still working on the code.

**[Try the demo](https://tandem-31s.pages.dev/demo/)** · [Pair an iPhone](docs/setup.md#pair-each-iphone) · [Host your own](docs/setup.md)

![Two small creatures ride a tandem under a night sky, beside the month’s spending, each person’s share, and recent purchases](docs/overview.png)

<details>
<summary>See analytics, savings and receipt review</summary>

<img alt="The pair with a telescope above monthly trends and a spending calendar" src="docs/analytics.png" width="52%">
<img alt="A jar of coins above the household’s savings and the road to each goal, on a phone" src="docs/savings.png" width="22%">
<img alt="The pair at a campfire above the receipts to review, on a phone" src="docs/review.png" width="22%">

</details>

## From receipt to ledger

Each phone has its own token, so Tandem knows who paid. **Payment captured** means the upload is safe in the private inbox. You can lock your phone while Tandem reads the receipt and looks for duplicates. Your press confirms the payment, so the receipt needs no success banner.

![Architecture showing the iPhone Shortcut sending receipts to a Supabase Edge Function, which checks them with Cloudflare Workers AI and stores drafts and expenses in Postgres. The web app reads and updates the household data.](docs/architecture.png)

If a café receipt shows **₹280** and a **₹40** tip, which amount should count? Open **Review → Failed to record**, check the receipt, and choose the total. Only saved expenses count. The demo lets you try this with fictional data. Refresh to start over.

## Savings

Add what each of you puts aside by hand: the amount, where it went, and a goal if you like. Savings never count as spending. If a payment was really savings, such as an SIP paid by UPI, open it and choose **This was savings** to move it across.

## Set up the iPhone Shortcut

Sign in to your household and open **Settings → iPhone shortcut**. Use your own upload address and authorization header. Repeat on the other phone with the other payer signed in.

<details>
<summary>See the actions in order</summary>

<img src="docs/shortcut.png" width="476" alt="Get Current App, check the selected UPI apps, take a screenshot, extract text, encode the screenshot, POST both fields, read message, and show a notification">

</details>

[Follow the setup guide](docs/setup.md#pair-each-iphone) to connect the two screenshot outputs, assign the Action Button, and test your first payment. Then [add Tandem to your Home Screen](docs/setup.md#5-add-tandem-to-the-home-screen) and, if you like, get a notification when the other person pays.

## Contribute

Tandem is open source, and ideas and fixes are welcome. Fork it, make your change on a branch, and open a pull request. The owner reviews every pull request, and only the owner can merge one. You can run the whole app with fictional data, without an account or an iPhone. [Read the contributing guide](CONTRIBUTING.md) to get started.

## License

[MIT](LICENSE)
