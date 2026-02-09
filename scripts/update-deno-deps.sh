#!/usr/bin/env bash
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
PROJECT_ROOT="$(cd "$SCRIPT_DIR/.." && pwd)"
PACKAGES_FILE="$PROJECT_ROOT/nix/packages.nix"

echo "==> Updating Deno dependencies hash..."

# Step 1: Replace hash with dummy
echo "==> Setting dummy hash..."
sed -i 's|outputHash = "sha256-[^"]*";|outputHash = "sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=";|' "$PACKAGES_FILE"

# Step 2: Build and capture output
echo "==> Building denoDeps to get actual hash..."
BUILD_OUTPUT=$(nix --extra-experimental-features 'nix-command flakes' build "$PROJECT_ROOT#denoDeps" --no-link 2>&1 || true)

# Step 3: Extract the actual hash
ACTUAL_HASH=$(echo "$BUILD_OUTPUT" | grep -oP '(?<=got:    )sha256-[A-Za-z0-9+/=]+' || true)

if [ -z "$ACTUAL_HASH" ]; then
  echo "ERROR: Could not extract hash from build output"
  echo "Build output:"
  echo "$BUILD_OUTPUT"
  exit 1
fi

echo "==> Found hash: $ACTUAL_HASH"

# Step 4: Update with correct hash
sed -i "s|outputHash = \"sha256-AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA=\";|outputHash = \"$ACTUAL_HASH\";|" "$PACKAGES_FILE"

echo "==> Successfully updated hash in nix/packages.nix"
echo "==> New hash: $ACTUAL_HASH"
