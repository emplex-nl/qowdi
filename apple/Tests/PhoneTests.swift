// Connects like a real phone does: scan, confirm, sign in, chat. Needs a running server:
// TEST_RUNNER_HB_LINK='qowdi://connect?…' TEST_RUNNER_HB_EMAIL=… TEST_RUNNER_HB_PASSWORD=… xcodebuild test -scheme Qowdi …
import XCTest

final class PhoneTests: XCTestCase {
    @MainActor func testConnectSignInAndChat() throws {
        let env = ProcessInfo.processInfo.environment
        guard let link = env["HB_LINK"].flatMap(URL.init), let email = env["HB_EMAIL"], let password = env["HB_PASSWORD"] else { throw XCTSkip("No server given") }
        continueAfterFailure = false
        let app = XCUIApplication(); let home = XCUIApplication(bundleIdentifier: "com.apple.springboard")
        app.launch(); shot("1-empty")
        XCUIDevice.shared.system.open(link)
        if home.buttons["Open"].waitForExistence(timeout: 5) { home.buttons["Open"].tap() }
        let connect = app.buttons["Connect"]; XCTAssert(connect.waitForExistence(timeout: 5)); shot("2-confirm"); connect.tap()
        if home.buttons["Allow"].waitForExistence(timeout: 3) { home.buttons["Allow"].tap() }
        let mail = app.webViews.textFields.firstMatch
        if mail.waitForExistence(timeout: 20) {
            shot("3-sign-in"); mail.tap(); mail.typeText(email)
            let word = app.webViews.secureTextFields.firstMatch; word.tap(); word.typeText(password + "\n")
        }
        if home.buttons["Not Now"].waitForExistence(timeout: 4) { home.buttons["Not Now"].tap() }
        if home.buttons["Allow"].waitForExistence(timeout: 6) { home.buttons["Allow"].tap() }
        let box = app.webViews.textViews.firstMatch; XCTAssert(box.waitForExistence(timeout: 20)); sleep(1); shot("4-home")
        box.tap(); sleep(1); shot("5-keyboard"); box.typeText("Say hello in five words."); shot("6-typing")
        // The field stays in use after the first message, so the keyboard does not drop and jump back.
        app.webViews.buttons["Send"].tap(); sleep(1); XCTAssert(app.keyboards.firstMatch.exists); shot("7-sent")
        XCTAssert(app.webViews.buttons["Try again"].waitForExistence(timeout: 60)); shot("8-answer")
        app.webViews.textViews.firstMatch.typeText("And in three words."); app.webViews.buttons["Send"].tap(); sleep(8); shot("9-second")
        app.webViews.firstMatch.swipeDown(); sleep(1); shot("10-away")
        app.webViews.firstMatch.pinch(withScale: 2, velocity: 1); sleep(1); shot("11-pinch")
    }
    // The same in Safari: TEST_RUNNER_HB_WEB=http://localhost:4747
    @MainActor func testSafariKeyboard() throws {
        guard let page = ProcessInfo.processInfo.environment["HB_WEB"].flatMap(URL.init), let email = ProcessInfo.processInfo.environment["HB_EMAIL"], let password = ProcessInfo.processInfo.environment["HB_PASSWORD"] else { throw XCTSkip("No server given") }
        let app = XCUIApplication(bundleIdentifier: "com.apple.mobilesafari"); app.launch(); app.open(page)
        let mail = app.webViews.textFields.firstMatch
        if mail.waitForExistence(timeout: 6) { mail.tap(); mail.typeText(email); let word = app.webViews.secureTextFields.firstMatch; word.tap(); word.typeText(password + "\n") }
        let any = app.webViews.textViews.firstMatch; XCTAssert(any.waitForExistence(timeout: 20)); sleep(5); shot("20-safari")
        any.tap(); sleep(2); shot("21-keyboard"); any.typeText("Say hello in five words."); app.webViews.buttons["Send"].tap(); sleep(1); XCTAssert(app.keyboards.firstMatch.exists); shot("22-sent"); sleep(6)
        app.webViews.firstMatch.swipeDown(); sleep(2); XCTAssertFalse(app.keyboards.firstMatch.exists); shot("23-away"); app.webViews.textViews.firstMatch.tap(); sleep(2); shot("24-again")
    }
    @MainActor private func shot(_ name: String) { let a = XCTAttachment(screenshot: XCUIScreen.main.screenshot()); a.name = name; a.lifetime = .keepAlways; add(a) }
}
