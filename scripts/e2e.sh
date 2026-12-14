#!/usr/bin/env bash
# e2e.sh: run the backend plugin against a real omega server.
#
# Builds omega at OMEGA_VERSION, starts it with mTLS and --require-auth, lets
# a root admin create a small domain tree, a group and a stored policy, then
# runs plugins/omega-backend/src/e2e.test.ts. That test starts a Backstage
# backend whose omega identity is a --decision-recorder (not an admin), which
# reads omega's policy bundle, and checks that the policies the plugin lists
# include the ones omega's own AuthZEN evaluation names as reasons.
#
# Needs Go, git, openssl, curl and yarn. OMEGA_BIN skips the build.
set -euo pipefail

OMEGA_VERSION="${OMEGA_VERSION:-v0.17.0}"
PORT="${OMEGA_E2E_PORT:-28791}"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
WORK="$ROOT/.e2e"
PKI="$WORK/pki"
CP="https://127.0.0.1:$PORT"

cleanup() {
	[[ -f "$WORK/server.pid" ]] && kill "$(cat "$WORK/server.pid")" 2>/dev/null || true
}
trap cleanup EXIT

if [[ -z "${OMEGA_BIN:-}" ]]; then
	if [[ ! -x "$WORK/omega-$OMEGA_VERSION" ]]; then
		echo "[e2e] building omega $OMEGA_VERSION"
		rm -rf "$WORK/src"
		git clone --quiet --depth 1 --branch "$OMEGA_VERSION" https://github.com/dyokto/omega "$WORK/src"
		CGO_ENABLED=0 go -C "$WORK/src" build -o "$WORK/omega-$OMEGA_VERSION" ./cmd/omega
	fi
	OMEGA_BIN="$WORK/omega-$OMEGA_VERSION"
fi

# issue NAME [URI-SAN] [IP-SAN]: a leaf signed by the test CA.
issue() {
	local ext="$PKI/$1.ext"
	{
		echo "basicConstraints=CA:FALSE"
		echo "keyUsage=digitalSignature"
		echo "extendedKeyUsage=serverAuth,clientAuth"
		if [[ -n "${2:-}" ]]; then echo "subjectAltName=URI:$2"; fi
		if [[ -n "${3:-}" ]]; then echo "subjectAltName=IP:$3"; fi
	} >"$ext"
	openssl req -new -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=$1" \
		-keyout "$PKI/$1.key" -out "$PKI/$1.csr" 2>/dev/null
	openssl x509 -req -in "$PKI/$1.csr" -CA "$PKI/ca.pem" -CAkey "$PKI/ca.key" \
		-CAcreateserial -days 1 -extfile "$ext" -out "$PKI/$1.pem" 2>/dev/null
}

as_root() { curl -fsS --cacert "$PKI/ca.pem" --cert "$PKI/root.pem" --key "$PKI/root.key" "$@"; }

rm -rf "$PKI" "$WORK/data" "$WORK/policies"
mkdir -p "$PKI" "$WORK/data" "$WORK/policies"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:P-256 -nodes -subj "/CN=e2e-ca" -days 1 \
	-keyout "$PKI/ca.key" -out "$PKI/ca.pem" 2>/dev/null
issue server "" 127.0.0.1
issue root spiffe://omega.local/platform/root
issue backstage spiffe://omega.local/platform/backstage
issue stranger spiffe://omega.local/platform/stranger

cat >"$WORK/policies/media.cedar" <<'CEDAR'
// Workloads in the media domain may read.
@id("media-may-read")
permit (
  principal in Domain::"media",
  action == Action::"read",
  resource
);

// The on-call group may page.
permit (
  principal in Group::"media:oncall",
  action == Action::"page",
  resource
);

permit (
  principal in Domain::"sports",
  action,
  resource
);

// Reaches the web workload only through entities.json.
permit (
  principal in Team::"news",
  action == Action::"review",
  resource
);
CEDAR

cat >"$WORK/policies/entities.json" <<'JSON'
[
  {
    "uid": { "type": "Spiffe", "id": "spiffe://omega.local/media/news/web" },
    "attrs": {},
    "parents": [{ "type": "Team", "id": "news" }]
  },
  { "uid": { "type": "Team", "id": "news" }, "attrs": {}, "parents": [] }
]
JSON

echo "[e2e] starting omega on :$PORT (mTLS, --require-auth)"
"$OMEGA_BIN" server --http-addr "127.0.0.1:$PORT" --trust-domain omega.local \
	--data-dir "$WORK/data" --policy-dir "$WORK/policies" \
	--tls-cert "$PKI/server.pem" --tls-key "$PKI/server.key" --client-ca "$PKI/ca.pem" \
	--require-auth --domain-root-admin spiffe://omega.local/platform/root \
	--decision-recorder spiffe://omega.local/platform/backstage \
	>"$WORK/server.log" 2>&1 &
echo $! >"$WORK/server.pid"
for _ in $(seq 1 100); do
	as_root -o /dev/null "$CP/healthz" 2>/dev/null && break
	sleep 0.1
done
as_root -o /dev/null "$CP/healthz" || { cat "$WORK/server.log" >&2; exit 1; }

echo "[e2e] creating domains, a group and a stored policy as the root admin"
for d in media media.news sports; do
	as_root -o /dev/null -X POST "$CP/v1/domains" -H 'Content-Type: application/json' -d "{\"name\":\"$d\"}"
done
as_root -o /dev/null -X POST "$CP/v1/domains/media/groups" -H 'Content-Type: application/json' -d '{"name":"oncall"}'
as_root -o /dev/null -X PUT "$CP/v1/domains/media/groups/oncall/members" -H 'Content-Type: application/json' \
	-d '{"principal":"spiffe://omega.local/media/news/web"}'
as_root -o /dev/null -X POST "$CP/v1/policies" -H 'Content-Type: application/json' \
	-d '{"id":"block-web-deploy","text":"forbid (principal == Spiffe::\"spiffe://omega.local/media/news/web\", action == Action::\"deploy\", resource);"}'

echo "[e2e] running the backend plugin against omega"
export OMEGA_E2E_BASE_URL="$CP"
export OMEGA_E2E_PKI="$PKI"
cd "$ROOT/plugins/omega-backend"
yarn backstage-cli package test --watchAll=false --runInBand src/e2e.test.ts
