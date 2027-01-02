#!/bin/sh
# Makes the iPhone app for the iPhones that are registered in your Apple team. Qowdi then offers it under Get the app, on your own https address.
# Needs Local.xcconfig with your team, and an App Store Connect key: ASC_KEY (the .p8 file), ASC_KEY_ID and ASC_ISSUER.
set -eu
cd "$(dirname "$0")"; build=$(date +%Y%m%d%H%M); version=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' ../package.json); team=$(sed -n 's/^DEVELOPMENT_TEAM *= *//p' Local.xcconfig)
auth() { "$@" -allowProvisioningUpdates -authenticationKeyPath "$ASC_KEY" -authenticationKeyID "$ASC_KEY_ID" -authenticationKeyIssuerID "$ASC_ISSUER"; }
xcodegen -q; rm -rf build/ipa build/phone.xcarchive build/export.plist
auth xcodebuild -quiet -project Qowdi.xcodeproj -scheme Qowdi -configuration Release -destination generic/platform=iOS -derivedDataPath build/phone -archivePath build/phone.xcarchive CURRENT_PROJECT_VERSION="$build" MARKETING_VERSION="$version" archive
plutil -create xml1 build/export.plist; plutil -insert method -string debugging build/export.plist; plutil -insert signingStyle -string automatic build/export.plist; plutil -insert teamID -string "$team" build/export.plist
auth xcodebuild -quiet -exportArchive -archivePath build/phone.xcarchive -exportPath build/ipa -exportOptionsPlist build/export.plist
# The address has a part that nobody can guess, because the phone fetches the app without signing in.
key=$(openssl rand -hex 24); mv build/ipa/Qowdi.ipa build/Qowdi.ipa; (umask 077; printf '{"build":%s,"key":"%s"}\n' "$build" "$key" > build/phone.json)
echo "Qowdi for iPhone, build $build"
