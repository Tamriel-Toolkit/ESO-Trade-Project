#!/usr/bin/env bash
# Builds the production setup and checks it over real HTTPS with a made-up catalog.
# It creates and deletes this project's Docker volumes, so it only runs in CI.
set -euo pipefail
cd "$(dirname "$0")/.."
[ "${CI:-}" = true ] || { echo "This deletes the site's Docker volumes. It only runs in CI."; exit 1; }

export SITE_DOMAIN=localhost RELEASE=test-a
work=$(mktemp -d)
compose() { docker compose -f docker-compose.prod.yml -f "$work/test.yml" "$@"; }
finish() {
    status=$?
    [ $status -eq 0 ] || { compose logs --tail 60; echo 'Using ports 80 and 443:'; sudo ss -tunap '( sport = :80 or sport = :443 )'; }
    compose --profile tools --profile backup down --volumes --timeout 20
    exit $status
}
trap finish EXIT
pass() { echo "ok - $1"; }
fail() { echo "FAILED - $1"; exit 1; }
site() { curl -sk --max-time 20 -b "$work/cookies" -c "$work/cookies" "$@"; }
status() { site -o /dev/null -w '%{http_code}' "$@"; }
expect() { [ "$2" = "$3" ] && pass "$1" || fail "$1: expected '$3', got '$2'"; }
contains() { grep -qiE -- "$3" <<<"$2" && pass "$1" || fail "$1: no '$3' in: $2"; }

# Stands in for storage on another machine.
mkdir -m 777 "$work/storage"
cat > "$work/test.yml" <<YML
services:
  # GitHub's machines sometimes use port 443 on another local address.
  web: { ports: !override ['127.0.0.1:80:80', '127.0.0.1:443:443'] }
  backup:
    environment: { RESTIC_REPOSITORY: /storage, RESTIC_PASSWORD: only-for-this-test }
    volumes: ['$work/storage:/storage']
YML
backup() { compose run --rm --no-deps -T backup node backup/run.js "$@"; }

compose --profile tools --profile backup build
for part in api web catalog backup; do docker tag "eso-marketplace-$part:test-a" "eso-marketplace-$part:test-b"; done

contents=$(docker run --rm --entrypoint sh eso-marketplace-api:test-a -c 'find /app -path /app/node_modules -prune -o -type f -print')
if grep -E '\.(db|env|log)|test|data-pipeline|exports' <<<"$contents"; then fail 'the API image holds files it should not'; fi
pass 'the API image holds only what it runs'
compose run --rm catalog populate_sqlite.py --help >/dev/null && pass 'the catalog importer runs'

node deploy/make_test_catalog.js "$work/eso_catalog.db"
chmod 755 "$work"; chmod 644 "$work/eso_catalog.db"
compose run --rm --no-deps -T -v "$work:/fixture:ro" api cp /fixture/eso_catalog.db /data/eso_catalog.db
compose up --detach --wait --wait-timeout 180

base=https://localhost
expect 'http goes to https' "$(curl -s -o /dev/null -w '%{http_code} %{redirect_url}' http://localhost/builds)" '308 https://localhost/builds'
expect 'the API works' "$(status $base/api/status)" 200
expect 'a deep link loads the site' "$(status $base/builds/12)" 200
discord='Mozilla/5.0 (compatible; Discordbot/2.0; +https://discordapp.com)'
preview=$(site -A "$discord" "$base/sets/Order%27s%20Wrath")
contains 'a link preview names the page' "$preview" "og:title\" content=\"Order&#39;s Wrath"
contains 'a link preview points to this site' "$preview" 'og:url" content="https://localhost/sets/'
expect 'a preview of a missing build' "$(status -A "$discord" $base/builds/999999)" 404
contains 'people get the website at the same address' "$(site "$base/sets/Order%27s%20Wrath")" '<div id="root">'
headers=$(site -D - -o /dev/null $base/)
contains 'pages are always checked for a new version' "$headers" '^cache-control: no-cache'
contains 'HTTPS is remembered' "$headers" '^strict-transport-security: max-age='
contains 'only our own scripts run' "$headers" "^content-security-policy: default-src 'self'"
script=$(site $base/ | grep -oE '/assets/[^"]+\.js' | head -1)
headers=$(site --compressed -D - -o /dev/null "$base$script")
contains 'built files are kept by browsers' "$headers" '^cache-control: .*immutable'
contains 'built files are compressed' "$headers" '^content-encoding: gzip'
expect 'a missing built file is an error' "$(status $base/assets/missing.js)" 404

contains 'the API is healthy' "$(compose exec -T api node -e "fetch('http://127.0.0.1:5001/health/ready').then(r=>r.text()).then(console.log)")" '"ok":true'
for private in health/ready metrics; do
    grep -qE 'http_requests|"ok"' <<<"$(site $base/$private)" && fail "visitors can read /$private" || pass "visitors can't read /$private"
done
id=$(site -D - -o /dev/null $base/api/builds | tr -d '\r' | sed -n 's/^x-request-id: //Ip')
for name in api web; do contains "the $name log has the request's ID" "$(compose logs --no-log-prefix $name | grep -F "${id:-none}")" 'request_id'; done
contains 'visitor addresses are shortened in the web log' "$(compose logs --no-log-prefix web | grep -F "$id")" '"(remote|client)_ip":"[0-9.]+\.0"'

icon=$(site -D - -o /dev/null $base/api/icons/gear_breton_ring_a.png)
contains 'icons come from this site' "$icon" '^content-type: image/(png|svg)'

for name in api web; do
    id=$(compose ps -q $name)
    expect "$name does not run as root" "$(docker exec "$id" id -u)" 1000
    docker exec "$id" sh -c 'touch /app/x || touch /srv/x' 2>/dev/null && fail "$name can change its own files" || pass "$name can't change its own files"
done
expect 'only the web server is reachable' "$(docker ps --format '{{.Names}} {{.Ports}}' | grep -c -- '->')" 1

account='{"username":"deploy_test","email":"deploy@example.test","eso_handle":"@deploy_test","password":"correct horse battery 7"}'
register=$(site -D - -H 'Content-Type: application/json' -H 'X-ESO-CSRF: 1' -H "Origin: $base" -d "$account" $base/api/auth/register)
contains 'signing up sets a protected cookie' "$register" '^set-cookie: __Host-eso_session=.*httponly.*secure'
expect 'the session works' "$(status $base/api/saved-searches)" 200
expect 'another website is refused' "$(status -X POST -H 'Origin: https://other.test' -H 'X-ESO-CSRF: 1' $base/api/auth/logout)" 403

# A new release, then back to the old one. Both replace the containers and keep the data.
for release in test-b test-a; do
    id=$(compose ps -q api)
    docker stop "$id" >/dev/null
    expect 'the API stops cleanly' "$(docker inspect -f '{{.State.ExitCode}}' "$id")" 0
    docker logs "$id" 2>&1 | grep -q 'closed cleanly' || fail 'the database was not closed'
    RELEASE=$release compose up --detach --wait --wait-timeout 180
    expect "still signed in after switching to $release" "$(status $base/api/saved-searches)" 200
done

backup status 2>/dev/null && fail 'reports a backup that was never made' || pass 'a missing backup is reported'
backup once 2>/dev/null && fail 'claims to have used storage that is not set up' || pass 'storage that is not set up is an error'
compose run --rm --no-deps -T backup restic init
backup once
backup status && pass 'a backup is saved while the site runs'
sudo find "$work/storage/data" -type f | grep -q . || fail 'the storage holds no backup data'
sudo grep -rqaE 'SQLite format 3|deploy_test' "$work/storage" && fail 'the backup is readable without its password' || pass 'the stored files show nothing readable'
compose run --rm --no-deps -T -e RESTIC_PASSWORD=wrong backup restic snapshots >/dev/null 2>&1 && fail 'a wrong password works' || pass 'a wrong password is refused'
backup restore 2>/dev/null && fail 'restored over a running site' || pass 'restoring is refused while the API runs'

# Lose the whole server, then bring everything back from the storage alone.
compose --profile tools --profile backup down --volumes
started=$SECONDS
backup restore
compose up --detach --wait --wait-timeout 180
expect 'after losing the server, the account and session are back' "$(status $base/api/saved-searches)" 200
echo "Restoring took $((SECONDS - started)) seconds."

# Again over a newer database: what came after the backup goes, and the old files are kept aside.
later='{"username":"after_backup","email":"after@example.test","eso_handle":"@after_backup","password":"correct horse battery 7"}'
expect 'a later account' "$(curl -sk -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -H 'X-ESO-CSRF: 1' -d "$later" $base/api/auth/register)" 200
compose stop api
backup restore
compose up --detach --wait --wait-timeout 180
expect 'the later account is gone after restoring' "$(curl -sk -o /dev/null -w '%{http_code}' -H 'Content-Type: application/json' -H 'X-ESO-CSRF: 1' -d '{"usernameOrEmail":"after_backup","password":"correct horse battery 7"}' $base/api/auth/login)" 401
expect 'the replaced database is kept' "$(compose exec -T api sh -c 'ls -d /data/replaced-*/eso_catalog.db | wc -l')" 1

codes=$(for n in $(seq 1 110); do status -H "X-Forwarded-For: 203.0.113.$n" $base/api/builds; echo; done | sort | uniq -c)
contains 'inventing addresses does not avoid the request limit' "$codes" ' 429'
echo 'All deployment checks passed.'
