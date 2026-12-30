#!/bin/bash

# Deploy script for ha-home-dashboard-strategy
# Builds the bundle, copies it to Home Assistant via SMB mount, and bumps
# the Lovelace resource URL with a ?v=<git-sha> query string so browsers
# always load the new file instead of a cached version.
#
# Usage: ./deploy.sh [mount-path] [ha-url] [ha-token]
#
# ha-token: A Long-Lived Access Token from your HA profile page.
# Can also be set via HA_TOKEN env var.
#
# Examples:
#   HA_TOKEN=xxx ./deploy.sh
#   ./deploy.sh /Volumes/homeassistant http://homeassistant.local:8123 <token>

set -e

# Configuration
MOUNT_PATH="${1:-/Volumes/config}"
HA_URL="${2:-http://homeassistant.local:8123}"
HA_TOKEN="${3:-$HA_TOKEN}"
STRATEGIES_PATH="$MOUNT_PATH/www/strategies"
BUNDLE_NAME="rooms_sections_strategy.js"
LOCAL_BUNDLE="dist/$BUNDLE_NAME"
RESOURCE_BASE_URL="/local/strategies/$BUNDLE_NAME"
RESOURCE_ID="2ccfdb06ed1c4361ac43f8105a666112"

echo "🏗️  Building strategy bundle..."
npm run build

echo "📁 Checking SMB mount..."
if [ ! -d "$MOUNT_PATH" ]; then
    echo "❌ Mount path not found: $MOUNT_PATH"
    echo "   Please mount your SMB share first:"
    echo "   mkdir -p $MOUNT_PATH"
    echo "   mount_smbfs //homeassistant:homeassistant.@homeassistant.local/config $MOUNT_PATH"
    exit 1
fi

echo "📋 Creating strategies folder if needed..."
mkdir -p "$STRATEGIES_PATH"

echo "📤 Copying bundle to $STRATEGIES_PATH..."
cp "$LOCAL_BUNDLE" "$STRATEGIES_PATH/$BUNDLE_NAME"

# Stamp the resource URL with the current git sha so HA/browsers bypass cache.
VERSION=$(git rev-parse --short HEAD 2>/dev/null || date +%s)
VERSIONED_URL="${RESOURCE_BASE_URL}?v=${VERSION}"

if [ -n "$HA_TOKEN" ]; then
    echo "🔗 Updating HA resource URL to $VERSIONED_URL..."
    HTTP_STATUS=$(curl -s -o /dev/null -w "%{http_code}" \
        -X POST "$HA_URL/api/lovelace/resources/$RESOURCE_ID" \
        -H "Authorization: Bearer $HA_TOKEN" \
        -H "Content-Type: application/json" \
        -d "{\"res_type\": \"module\", \"url\": \"$VERSIONED_URL\"}")
    if [ "$HTTP_STATUS" = "200" ] || [ "$HTTP_STATUS" = "201" ]; then
        echo "✅ Resource URL updated."
    else
        echo "⚠️  Resource update returned HTTP $HTTP_STATUS — update the ?v= param manually in HA dashboard resources."
    fi
else
    echo "ℹ️  No HA_TOKEN set — skipping resource URL update."
    echo "   Add ?v=$VERSION to the resource URL manually, or re-run with HA_TOKEN=<token>."
fi

echo ""
echo "✅ Deploy complete! (version: $VERSION)"
echo ""
echo "📍 Next steps:"
echo "   1. Open Home Assistant: $HA_URL"
echo "   2. Hard-refresh the browser (Cmd+Shift+R)"
echo ""
