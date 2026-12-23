# Decides whether the site needs publishing, and warns when the database needs updating first.
set -euo pipefail
deployments="repos/$GITHUB_REPOSITORY/deployments"
live=$BEFORE
for id in $(gh api "$deployments?environment=production&per_page=30" --jq '.[].id'); do
  if [ "$(gh api "$deployments/$id/statuses" --jq '.[0].state')" = success ]; then
    live=$(gh api "$deployments/$id" --jq .sha)
    break
  fi
done
# The very first run has nothing to compare with.
git cat-file -e "${live:-none}^{commit}" 2>/dev/null || live=$GITHUB_SHA
changed() { ! git diff --quiet "$live" "$GITHUB_SHA" -- "$@"; }

if [ "$GITHUB_EVENT_NAME" = workflow_dispatch ] ||
  changed src public functions local index.html package.json package-lock.json vite.config.mjs tsconfig.json wrangler.jsonc; then
  echo 'site=true' >>"$GITHUB_OUTPUT"
  echo 'The website has changes to publish.' >>"$GITHUB_STEP_SUMMARY"
else
  echo 'site=false' >>"$GITHUB_OUTPUT"
  echo 'The website is unchanged, so there is nothing to publish.' >>"$GITHUB_STEP_SUMMARY"
fi
if changed supabase; then
  echo '::warning title=Update Supabase before you approve::This version changes files in supabase/. If you have not applied them yet, do that first, or the website may stop working.'
  {
    echo '### Update Supabase before you approve'
    echo 'These files are not applied automatically:'
    git diff --name-status "$live" "$GITHUB_SHA" -- supabase | sed 's/^/- /'
  } >>"$GITHUB_STEP_SUMMARY"
fi
