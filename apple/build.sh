#!/bin/sh
# Makes the Mac app that Qowdi hands out, with a build number so that installed apps know when this one is newer.
set -eu
cd "$(dirname "$0")"; build=$(date +%Y%m%d%H%M); version=$(sed -n 's/^  "version": "\(.*\)",$/\1/p' ../package.json)
xcodegen -q
xcodebuild -quiet -project Qowdi.xcodeproj -scheme QowdiMac -destination 'generic/platform=macOS' -configuration Release -derivedDataPath build/mac build CODE_SIGN_INJECT_BASE_ENTITLEMENTS=NO CURRENT_PROJECT_VERSION="$build" MARKETING_VERSION="$version" DEPLOYMENT_POSTPROCESSING=YES STRIP_INSTALLED_PRODUCT=YES STRIP_STYLE=debugging
codesign --verify --deep --strict build/mac/Build/Products/Release/Qowdi.app
ditto -ck --keepParent build/mac/Build/Products/Release/Qowdi.app build/Qowdi.zip.new
mv build/Qowdi.zip.new build/Qowdi.zip; printf '{"build":%s}\n' "$build" > build/Qowdi.json
echo "Qowdi for Mac, build $build"
