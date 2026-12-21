#!/bin/zsh
# Build and deploy quran.software from a checkout on the Mac.
# Reads the Cloudflare token from stdin (one line), never from disk or argv.
#   ssh imac 'zsh ~/AgentJobs/timings-library/repo/scripts/mac-deploy.sh <branch>' < token
set -e
export PATH=/opt/homebrew/bin:/usr/local/bin:$PATH
read -r CLOUDFLARE_API_TOKEN; export CLOUDFLARE_API_TOKEN
export CLOUDFLARE_ACCOUNT_ID=23c4ed86016680e63c6c038a14a9806b
BRANCH=${1:-preview}
cd "$(dirname "$0")/.."
nice -n 15 node scripts/build-site.mjs
# the API files (/timings/v1/*) live in R2, not in the Pages deployment (20,000-file limit)
nice -n 15 node scripts/r2-sync.mjs
nice -n 15 npx -y wrangler@4 pages deploy dist --project-name quran-software --branch "$BRANCH" --commit-dirty=true 2>&1 | grep -v "^\s*$" | tail -6
