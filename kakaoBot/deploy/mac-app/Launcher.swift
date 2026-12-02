import AppKit
import Foundation
import Darwin

// Keep this launcher unchanged when updating Node or the JavaScript bot.
let app = NSApplication.shared
app.setActivationPolicy(.accessory)
let profile = CommandLine.arguments.dropFirst().first ?? "test"
guard ["test", "prod", "check"].contains(profile) else { exit(64) }
let root = FileManager.default.homeDirectoryForCurrentUser.appendingPathComponent("Projects/apart/kakaoBot")
let child = Process()
child.executableURL = URL(fileURLWithPath: "/opt/homebrew/opt/node@24/bin/node")
child.currentDirectoryURL = root
child.arguments = ["--env-file=\(root.path)/.env.\(profile == "check" ? "test" : profile)", "\(root.path)/src/mac-bridge.mjs"] + (profile == "check" ? ["--check"] : [])
let logRoot = root.appendingPathComponent("data/\(profile == "prod" ? "prod" : "test")")
for (name, isError) in [("bot.out.log", false), ("bot.err.log", true)] {
    let url = logRoot.appendingPathComponent(name)
    if let file = try? FileHandle(forWritingTo: url) {
        file.seekToEndOfFile()
        if isError { child.standardError = file } else { child.standardOutput = file }
    }
}
signal(SIGTERM, SIG_IGN)
signal(SIGINT, SIG_IGN)
let term = DispatchSource.makeSignalSource(signal: SIGTERM, queue: .main)
let interrupt = DispatchSource.makeSignalSource(signal: SIGINT, queue: .main)
for source in [term, interrupt] { source.setEventHandler { if child.isRunning { child.terminate() } }; source.resume() }
child.terminationHandler = { process in exit(process.terminationStatus) }
do { try child.run() } catch { fputs("bot-launch-failed\n", stderr); exit(1) }
app.run()
