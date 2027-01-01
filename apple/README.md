# Qowdi for Mac and iPhone

Small native apps around the same Qowdi. They need Xcode 26 or newer and [XcodeGen](https://github.com/yonaskolb/XcodeGen).

```sh
brew install xcodegen
cd apple
echo 'DEVELOPMENT_TEAM = YOURTEAMID' > Local.xcconfig
xcodegen
open Qowdi.xcodeproj
```

Your team id is at [developer.apple.com/account](https://developer.apple.com/account) under Membership. `Local.xcconfig` stays on your computer. If Xcode says the app id is taken, change `nl.emplex.qowdi` in `project.yml`.

**Mac:** choose the scheme *QowdiMac* and press Run. It adds a menu bar icon, notifications and shortcuts.

**iPhone:** connect the phone, choose the scheme *Qowdi* and press Run. On the computer open **Settings, Your phone** and point the iPhone camera at the code. The app then trusts only the certificate of your computer. With a free Apple account you have to install the app again every 7 days.
