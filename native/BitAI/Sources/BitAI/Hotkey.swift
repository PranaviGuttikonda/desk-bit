import CoreGraphics
import Foundation

/*
 * Watches for a double tap of the right Option key, Bit's talk shortcut.
 *
 * Given: a {"type":"hotkey","on":true} request.
 * Approach: a listen-only event tap on modifier changes and key presses, on
 * its own thread with its own run loop (the main thread is busy reading
 * stdin). A tap counts when right Option goes down and comes back up within
 * 300 ms with no other key or modifier in between. Two taps less than 400 ms
 * apart are a double tap. Typing with Option (for special characters) or
 * holding it never counts. The tap only listens, so the key still works
 * normally everywhere else.
 *   {"type":"hotkey"}                         double tap seen
 *   {"type":"hotkeyStatus","ok":true}         watching
 *   {"type":"hotkeyStatus","ok":false}        Input Monitoring not allowed yet
 * Without permission it asks macOS once, then retries every 5 seconds, since
 * the user may allow Bit in System Settings while it runs.
 */
final class Hotkey: @unchecked Sendable {
    private static let rightOption: Int64 = 61  // kVK_RightOption
    private static let maxTap: TimeInterval = 0.3
    private static let maxGap: TimeInterval = 0.4

    private var thread: Thread?
    private var tap: CFMachPort?
    private var downAt: Date?       // right Option went down here, still clean
    private var lastTapAt: Date?    // end of the previous clean tap
    private var reported: Bool?

    func start() {
        guard thread == nil else { return }
        let t = Thread { [weak self] in self?.run() }
        t.name = "bit-ai.hotkey"
        thread = t
        t.start()
    }

    private func run() {
        if !CGPreflightListenEventAccess() { _ = CGRequestListenEventAccess() }
        while !install() {
            report(false)
            Thread.sleep(forTimeInterval: 5)
        }
        report(true)
        CFRunLoopRun()
    }

    /** Creates the tap and adds it to this thread's run loop; false without permission. */
    private func install() -> Bool {
        let mask = CGEventMask(1 << CGEventType.flagsChanged.rawValue) | CGEventMask(1 << CGEventType.keyDown.rawValue)
        let me = Unmanaged.passUnretained(self).toOpaque()
        guard let port = CGEvent.tapCreate(tap: .cgSessionEventTap, place: .headInsertEventTap,
                                           options: .listenOnly, eventsOfInterest: mask,
                                           callback: { _, type, event, info in
                                               if let info {
                                                   Unmanaged<Hotkey>.fromOpaque(info).takeUnretainedValue()
                                                       .handle(type: type, event: event)
                                               }
                                               return Unmanaged.passUnretained(event)
                                           }, userInfo: me) else { return false }
        tap = port
        let source = CFMachPortCreateRunLoopSource(kCFAllocatorDefault, port, 0)
        CFRunLoopAddSource(CFRunLoopGetCurrent(), source, .commonModes)
        CGEvent.tapEnable(tap: port, enable: true)
        return true
    }

    private func report(_ ok: Bool) {
        guard reported != ok else { return }
        reported = ok
        emit(["type": "hotkeyStatus", "ok": ok])
    }

    private func handle(type: CGEventType, event: CGEvent) {
        switch type {
        case .tapDisabledByTimeout, .tapDisabledByUserInput:
            if let tap { CGEvent.tapEnable(tap: tap, enable: true) }
        case .keyDown:
            downAt = nil
            lastTapAt = nil
        case .flagsChanged:
            onModifiers(event)
        default:
            break
        }
    }

    private func onModifiers(_ event: CGEvent) {
        let now = Date()
        let others: CGEventFlags = [.maskShift, .maskControl, .maskCommand, .maskSecondaryFn]
        guard event.getIntegerValueField(.keyboardEventKeycode) == Hotkey.rightOption,
              event.flags.intersection(others).isEmpty else {
            // Any other modifier breaks the sequence.
            downAt = nil
            lastTapAt = nil
            return
        }
        if event.flags.contains(.maskAlternate) {
            downAt = now
            return
        }
        guard let down = downAt, now.timeIntervalSince(down) <= Hotkey.maxTap else {
            downAt = nil
            lastTapAt = nil
            return
        }
        downAt = nil
        if let last = lastTapAt, down.timeIntervalSince(last) <= Hotkey.maxGap {
            lastTapAt = nil
            emit(["type": "hotkey"])
        } else {
            lastTapAt = now
        }
    }
}

let hotkey = Hotkey()
