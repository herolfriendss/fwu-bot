#!/usr/bin/env bash
# Vérification complète V2 (section 4 du cahier des charges). Résumé en fin de sortie.
set -u
cd "$(dirname "$0")/.." || exit 1
OUT=${VERIFY_OUT:-/tmp/fwu-verify}; mkdir -p "$OUT"; status=0
run() { local name=$1; shift; if "$@" >"$OUT/$name.log" 2>&1; then echo "OK   $name"; else echo "FAIL $name"; status=1; fi; }

# Préflight (P0-13) : mêmes conditions que la CI (Node 24 + PostgreSQL 16), sinon le dire avant de lancer.
node_major=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null || echo 0)
if [ "$node_major" -lt 24 ]; then echo "AVERT Node $node_major : la CI utilise Node 24 (package.json « engines »)."; fi
if [ -z "${SHARED_DATABASE_URL_TEST:-}" ]; then
  echo "AVERT SHARED_DATABASE_URL_TEST absente : les tests PostgreSQL du bot seront ignorés (« skipped »)."
  echo "      Démarrer une base jetable comme la CI :"
  echo "      docker run -d --name fwu-pg -e POSTGRES_PASSWORD=postgres -e POSTGRES_DB=fwu_test -p 5432:5432 postgres:16"
  echo "      export SHARED_DATABASE_URL_TEST=postgres://postgres:postgres@localhost:5432/fwu_test"
  if [ "${VERIFY_REQUIRE_PG:-0}" = "1" ]; then echo "FAIL postgres (VERIFY_REQUIRE_PG=1)"; exit 1; fi
elif command -v psql >/dev/null 2>&1 && ! psql "$SHARED_DATABASE_URL_TEST" -Atqc "select 1" >/dev/null 2>&1; then
  echo "FAIL postgres : SHARED_DATABASE_URL_TEST est définie mais la base ne répond pas (arrêtée ?)."
  exit 1
fi
run bot-test npm --prefix bot test
run smoke npm --prefix bot run smoke
run audit-commands npm --prefix bot run audit:commands
run audit-replies npm --prefix bot run audit:replies
run vitest npx vitest run
run tsc npx tsc --noEmit
run eslint npx eslint .
run python python3 -m unittest discover -s scripts -p "test_*.py"
rm -rf scripts/__pycache__
grep -E "^(#|ℹ) (tests|pass|fail|skipped)" "$OUT/bot-test.log" | tr '\n' ' '; echo
grep -E '"(runs|findings)"' "$OUT/smoke.log" | tr -d ' \n'; echo
grep -E "Tests  " "$OUT/vitest.log"
grep -E "problems" "$OUT/eslint.log" || echo "eslint: 0 problème"
grep -E "^Ran|^(OK|FAILED)" "$OUT/python.log" | tr '\n' ' '; echo
exit $status
