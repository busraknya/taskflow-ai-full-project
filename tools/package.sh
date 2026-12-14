#!/usr/bin/env bash
# Builds the buyer ZIP: dist/taskflow-<version>.zip
#
#   tools/package.sh          # from the current commit
#   tools/package.sh v1.0.0   # from a tag or any other commit
#
# Only committed files go in (git archive), so .env files, node_modules,
# build output and other untracked or ignored files can never be included.
# Paths marked export-ignore in .gitattributes (internal docs, CI, this
# script) are left out. The ZIP is checked before the script reports success.
set -euo pipefail

cd "$(git rev-parse --show-toplevel)"
ref="${1:-HEAD}"

fail() {
  echo "ERROR: $*" >&2
  exit 1
}

git rev-parse --verify --quiet "$ref^{commit}" >/dev/null || fail "unknown commit or tag: $ref"

# The ZIP holds the committed state; uncommitted edits would silently be missing.
if [ "$ref" = "HEAD" ] && ! git diff --quiet HEAD --; then
  fail "there are uncommitted changes to tracked files. Commit them first, or pass a tag/commit."
fi

# All parts must carry the same version.
version_of() {
  git show "$ref:$1" | sed -n -E "s/$2/\1/p" | head -n 1
}
backend=$(version_of backend/package.json '^  "version": "([^"]+)".*')
frontend=$(version_of frontend/package.json '^  "version": "([^"]+)".*')
android=$(version_of android/app/build.gradle.kts '^ *versionName = "([^"]+)".*')
[ -n "$backend" ] || fail "no version in backend/package.json"
if [ "$backend" != "$frontend" ] || [ "$backend" != "$android" ]; then
  fail "versions differ: backend $backend, frontend $frontend, android $android"
fi
git show "$ref:CHANGELOG.md" | grep -q "^## \[$backend\]" || fail "CHANGELOG.md has no section for $backend"

name="taskflow-$backend"
out="dist/$name.zip"
mkdir -p dist
rm -f "$out"
git archive --format=zip --prefix="$name/" -o "$out" "$ref"

# .github/ is not shipped, but buyers get the CI workflow as an example to copy.
tmp=$(mktemp -d)
trap 'rm -rf "$tmp"' EXIT
mkdir -p "$tmp/$name/docs/examples"
git show "$ref:.github/workflows/ci.yml" > "$tmp/$name/docs/examples/github-ci.yml"
(cd "$tmp" && zip -q "$OLDPWD/$out" "$name/docs/examples/github-ci.yml")

# Check the result.
files=$(unzip -Z1 "$out")

forbidden=$(printf '%s\n' "$files" | grep -E \
  -e '(^|/)\.env(\..*)?$' \
  -e '(^|/)local\.properties$' \
  -e '\.(jks|keystore|p12|pfx|pem|key)$' \
  -e '(^|/)(node_modules|build|dist|\.next|venv|\.venv|__pycache__|\.idea|\.gradle|coverage)/' \
  -e '(^|/)(AGENTS|CLAUDE)\.md$' \
  -e '(^|/)\.DS_Store$' \
  -e "^$name/(analysis|\.github)/" \
  | grep -v -E '(^|/)\.env\.example$' || true)
if [ -n "$forbidden" ]; then
  rm -f "$out"
  fail "files that must not be shipped were found (ZIP deleted):
$forbidden"
fi

# Only these docs go to buyers; any other .md is internal and must not ship.
allowed_docs="README.md CHANGELOG.md THIRD_PARTY_NOTICES.md docs/INSTALL.md ml-service/MODEL_CARD.md
tools/loadtest/README.md tools/validation/README.md"
extra_docs=$(printf '%s\n' "$files" | grep -iE '\.md$' | sed "s|^$name/||" \
  | grep -vxF -f <(printf '%s\n' $allowed_docs) || true)
if [ -n "$extra_docs" ]; then
  rm -f "$out"
  fail "unexpected .md files in ZIP (ZIP deleted); add them to allowed_docs only if buyers need them:
$extra_docs"
fi

for required in LICENSE README.md CHANGELOG.md THIRD_PARTY_NOTICES.md docs/INSTALL.md \
  .env.example docker-compose.yml deploy/Caddyfile android/gradlew docs/examples/github-ci.yml; do
  printf '%s\n' "$files" | grep -qx "$name/$required" || { rm -f "$out"; fail "missing from ZIP: $required"; }
done

count=$(printf '%s\n' "$files" | grep -vc '/$')
size=$(du -h "$out" | cut -f1)
sum=$(shasum -a 256 "$out" | cut -d' ' -f1)
echo "Built $out"
echo "  commit:  $(git rev-parse --short "$ref^{commit}")"
echo "  files:   $count"
echo "  size:    $size"
echo "  sha256:  $sum"
