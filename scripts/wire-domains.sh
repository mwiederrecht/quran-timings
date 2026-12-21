#!/bin/zsh
# Attach the custom domains once the Cloudflare zones are active. Run on the Mac, token on stdin:
#   ssh imac 'zsh ~/AgentJobs/timings-library/repo/scripts/wire-domains.sh' < token
#   quran.software                         -> Pages project quran-software (the site and API)
#   www.quran.software, qurantimings.com,
#   www.qurantimings.com                   -> Pages project quran-software-redirects (301s, redirects/)
set -e
export PATH=/opt/homebrew/bin:/usr/local/bin:$PATH
read -r T
A=23c4ed86016680e63c6c038a14a9806b
ZQ=bd6b354097866bc0efe8966e0f4fdebe   # quran.software
ZT=962bbb254356e8cdfe58470969b5c8b8   # qurantimings.com
api() { curl -s -X "$1" -H "Authorization: Bearer $T" -H "Content-Type: application/json" "https://api.cloudflare.com/client/v4$2" ${3:+-d "$3"}; }
for z in $ZQ $ZT; do api GET /zones/$z | python3 -c "import sys,json;r=json.load(sys.stdin)['result'];print(r['name'],r['status'])"; done
api POST /accounts/$A/pages/projects '{"name":"quran-software-redirects","production_branch":"main"}' >/dev/null || true
cd "$(dirname "$0")/../redirects"
CLOUDFLARE_API_TOKEN=$T CLOUDFLARE_ACCOUNT_ID=$A npx -y wrangler@4 pages deploy public --project-name quran-software-redirects --branch main --commit-dirty=true 2>&1 | tail -2
dns() { api POST /zones/$1/dns_records "{\"type\":\"CNAME\",\"name\":\"$2\",\"content\":\"$3\",\"proxied\":true}" | python3 -c "import sys,json;d=json.load(sys.stdin);print('dns $2',d['success'],d['errors'][:1])"; }
dom() { api POST /accounts/$A/pages/projects/$1/domains "{\"name\":\"$2\"}" | python3 -c "import sys,json;d=json.load(sys.stdin);print('domain $2',d['success'],d['errors'][:1])"; }
dns $ZQ quran.software quran-software.pages.dev
dns $ZQ www.quran.software quran-software-redirects.pages.dev
dns $ZT qurantimings.com quran-software-redirects.pages.dev
dns $ZT www.qurantimings.com quran-software-redirects.pages.dev
dom quran-software quran.software
dom quran-software-redirects www.quran.software
dom quran-software-redirects qurantimings.com
dom quran-software-redirects www.qurantimings.com
