# Contribute to Tandem

Bug fixes, ideas and better words are all welcome. Every change reaches `main` through a pull request, which the owner reviews and merges.

## Before you start

- For a small fix, open a pull request straight away.
- For a new feature or a change to the database, [open an issue](https://github.com/atharv2802/tandem/issues) first, so that you don't build something that won't fit. Tandem is for one household of two people and stays small on purpose.
- To report a security problem, use [a private report](https://github.com/atharv2802/tandem/security/advisories/new). Don't open a public issue.

## Run it on your computer

You need Node 24 and Chrome. You don't need a Supabase or Cloudflare account, or an iPhone.

1. Fork the repository on GitHub, then clone your fork.

   ```sh
   git clone https://github.com/YOUR-USERNAME/tandem.git
   cd tandem
   npm ci
   ```

2. Start the app, then open <http://127.0.0.1:5193>.

   ```sh
   npm run dev -- --host 127.0.0.1 --port 5193
   ```

The app opens with a fictional household in a temporary database. Your edits reset when you restart it. To see the other person's side, choose **Settings → Switch to Mira**.

## Make your change

1. Create a branch.

   ```sh
   git switch -c short-name-for-your-change
   ```

2. Make one change per pull request. Leave unrelated code as it is.
3. Add or update a test when you change how something works.
4. Format the files you changed with `npx prettier --write path/to/file`.
5. Run the same checks as GitHub.

   ```sh
   npm run format
   npm test
   npm run build
   npm run test:ui
   ```

| To change                             | Look in                              |
| ------------------------------------- | ------------------------------------ |
| Pages, forms and totals               | `src/`                               |
| The animated scene                    | `src/Scene.tsx` and `src/scene.css`  |
| How a receipt is read                 | `supabase/functions/record-expense/` |
| The AI helpers                        | `functions/api/`                     |
| Tables and who can read or write them | `supabase/migrations/`               |
| The fictional household               | `local/sample.sql`                   |

For a database change, add a new file to `supabase/migrations/`. Never edit an existing one, because it has already run on real households.

## Keep private data out

This repository is public, and so is its history.

- Use made-up names, shops, amounts and references in code, tests and screenshots.
- Never add a real receipt, bank detail, phone token, password or key.

## Open a pull request

1. Push your branch to your fork, then open a pull request against `main`.
2. Say what changed and why. Add a screenshot if the change is visible.
3. Wait for the owner to start the tests. GitHub holds them for approval on pull requests from forks.
4. Fix any failing check, and reply to the review comments.

GitHub runs these checks:

- `quality` checks formatting, and stops new libraries with a known security problem.
- `backend` tests the database and receipt reading, then checks types and the build.
- `browser` uses the app in Chrome.
- `security` looks for security mistakes in the code with CodeQL.

The owner merges a pull request once the checks pass and the review is approved. Your commits become one commit on `main`. The owner then approves publishing the website, so a merged change may take a while to appear. Database changes are always applied by hand.

By contributing, you agree that your work is shared under the [MIT license](LICENSE).
