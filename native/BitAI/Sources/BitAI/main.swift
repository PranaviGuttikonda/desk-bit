import Foundation
import FoundationModels

/*
 * bit-ai: a small bridge between Bit (Electron) and Apple's on-device language model.
 *
 * Given: one JSON request per line on stdin.
 *   {"id":"1","type":"status"}
 *   {"id":"2","type":"ask","text":"What's due this week?","context":"Now: ..."}
 *   {"type":"reset"}
 *   {"type":"listen"} / {"type":"stopListening"}   see Listener.swift
 *   {"type":"hotkey","on":true}                     see Hotkey.swift
 * Approach: keep one LanguageModelSession so follow-up questions have the
 * conversation, stream each answer back as JSON lines on stdout, and let the
 * model call two tools (add a reminder, start a focus session). Tools only
 * describe the action; Bit performs it.
 *   {"id":"2","type":"chunk","text":"..."}   whole answer so far
 *   {"id":"2","type":"done","text":"..."}
 *   {"id":"2","type":"action","action":"addReminder","text":"...","at":1765000000000}
 *   {"id":"2","type":"error","message":"..."}
 */

// MARK: - Output

let outputQueue = DispatchQueue(label: "bit-ai.output")

/** Writes one JSON object as a line; serialized so lines never interleave. */
func emit(_ object: [String: Any]) {
    guard let data = try? JSONSerialization.data(withJSONObject: object),
          let line = String(data: data, encoding: .utf8) else { return }
    outputQueue.sync {
        FileHandle.standardOutput.write(Data((line + "\n").utf8))
    }
}

/// The request whose tools are running, so tool actions are tagged with it.
nonisolated(unsafe) var currentId = ""
/// Tools the current question asked for. Bit decides this from the user's
/// words, because a small model sometimes calls tools nobody asked for.
nonisolated(unsafe) var allowedTools: Set<String> = []
let notAsked = "The user did not ask for this. Do not call this tool; just answer the question."

// MARK: - Tools

/*
 * The tools describe their arguments with DynamicGenerationSchema instead of
 * the @Generable and @Guide macros, so the helper builds with the Command Line
 * Tools alone (the macro plugins only ship with full Xcode).
 */

func stringProperty(_ name: String, _ description: String) -> DynamicGenerationSchema.Property {
    DynamicGenerationSchema.Property(name: name, description: description,
                                     schema: DynamicGenerationSchema(type: String.self, guides: []))
}

/** Builds a tool's argument schema; the shapes are fixed, so failure is a programming error. */
func objectSchema(_ name: String, _ properties: [DynamicGenerationSchema.Property]) -> GenerationSchema {
    try! GenerationSchema(root: DynamicGenerationSchema(name: name, description: nil, properties: properties),
                          dependencies: [])
}

struct AddReminder: Tool {
    typealias Arguments = GeneratedContent

    let name = "addReminder"
    let description = "Sets a one-time reminder for the user at a date and time."
    let parameters = objectSchema("AddReminderArguments", [
        stringProperty("text", "What to remind the user about, in the user's own words"),
        stringProperty("date", "Date as YYYY-MM-DD"),
        stringProperty("time", "Time in 24-hour form as HH:mm, e.g. 09:00 or 21:30"),
    ])

    /**
     * Given: text, date and time chosen by the model.
     * Approach: parse them in the Mac's time zone; refuse times in the past
     * so the model can ask again instead of setting a reminder that never fires.
     */
    func call(arguments: GeneratedContent) async throws -> String {
        guard allowedTools.contains(name) else { return notAsked }
        let text = (try? arguments.value(String.self, forProperty: "text"))?
            .trimmingCharacters(in: .whitespacesAndNewlines) ?? ""
        let date = (try? arguments.value(String.self, forProperty: "date")) ?? ""
        let time = (try? arguments.value(String.self, forProperty: "time")) ?? ""
        let parser = DateFormatter()
        parser.locale = Locale(identifier: "en_US_POSIX")
        parser.timeZone = .current
        parser.dateFormat = "yyyy-MM-dd HH:mm"
        guard !text.isEmpty, let when = parser.date(from: "\(date) \(time)") else {
            return "Could not read the reminder or its time. Ask the user what and when."
        }
        if when < Date() {
            return "That time is in the past. Ask the user for a time in the future."
        }
        emit(["id": currentId, "type": "action", "action": "addReminder",
              "text": text, "at": Int(when.timeIntervalSince1970 * 1000)])
        let shown = DateFormatter.localizedString(from: when, dateStyle: .medium, timeStyle: .short)
        return "Reminder set: \(text), \(shown)."
    }
}

struct StartFocus: Tool {
    typealias Arguments = GeneratedContent

    let name = "startFocus"
    let description = "Starts a focus session timer for the user."
    let parameters = objectSchema("StartFocusArguments", [
        DynamicGenerationSchema.Property(
            name: "minutes",
            description: "Length of the session in minutes",
            schema: DynamicGenerationSchema(name: "FocusLength", description: nil, anyOf: ["15", "25", "50"])
        ),
    ])

    func call(arguments: GeneratedContent) async throws -> String {
        guard allowedTools.contains(name) else { return notAsked }
        let minutes = Int((try? arguments.value(String.self, forProperty: "minutes")) ?? "") ?? 25
        emit(["id": currentId, "type": "action", "action": "startFocus", "minutes": minutes])
        return "Focus session of \(minutes) minutes started."
    }
}

// MARK: - Session

let instructions = """
You are Bit, a small, friendly robot who lives on the user's Mac desktop and \
helps them keep track of their day. Answer in one to three short sentences, \
plainly and warmly, in plain text without markdown. Each message starts with \
the user's current schedule. It is the only thing you know about their \
classes, due dates, reminders and GitHub. Never make up assignments, classes, \
dates or events; if the schedule doesn't have it, say you don't see it. Call \
addReminder only when the user asks to be reminded, and startFocus only when \
they ask to focus or study now. Those two tools are the only things you can \
do. You can't control apps, music, settings or files, so never say you did \
something a tool didn't do; say you can't do that yet.
"""

/// Used when tools are off, so the model doesn't promise actions it can't take.
let plainInstructions = """
You are Bit, a small, friendly robot who lives on the user's Mac desktop and \
helps them keep track of their day. Answer in one to three short sentences, \
plainly and warmly, in plain text without markdown. Each message starts with \
the user's current schedule. It is the only thing you know about their \
classes, due dates, reminders and GitHub. Never make up assignments, classes, \
dates or events; if the schedule doesn't have it, say you don't see it. If the user asks \
you to set a reminder or start a focus session, tell them to use the \
Reminders or Focus tab. You can't take any action: never say you did \
something, only that you can't do it yet.
"""

func newSession() -> LanguageModelSession {
    LanguageModelSession(tools: [AddReminder(), StartFocus()], instructions: instructions)
}

/** Explains why the model can't be used, in words a person can act on. */
func availabilityReason() -> String? {
    switch SystemLanguageModel.default.availability {
    case .available:
        return nil
    case .unavailable(.deviceNotEligible):
        return "This Mac doesn't support Apple Intelligence."
    case .unavailable(.appleIntelligenceNotEnabled):
        return "Turn on Apple Intelligence in System Settings to talk to Bit."
    case .unavailable(.modelNotReady):
        return "Apple Intelligence is still downloading. Try again in a little while."
    case .unavailable:
        return "Apple Intelligence isn't available right now."
    }
}

// MARK: - Main loop

/// Tools are dropped after a failure that looks like the model choking on them,
/// so Bit can still answer questions even if actions don't work.
var useTools = true
var session = newSession() // top-level code runs on the main actor, like answer(id:text:context:)

@MainActor
func freshSession() -> LanguageModelSession {
    useTools ? newSession() : LanguageModelSession(instructions: plainInstructions)
}

/** Writes details to stderr; Bit prints them in its log with a [bit-ai] prefix. */
func log(_ text: String) {
    FileHandle.standardError.write(Data((text + "\n").utf8))
}

/**
 * Given: an error from the model.
 * Approach: turn the cases a person can do something about into plain words;
 * everything else gets the system's own description.
 */
func explain(_ error: Error) -> String {
    if let e = error as? LanguageModelSession.GenerationError {
        switch e {
        case .unsupportedLanguageOrLocale:
            return "Apple's model doesn't support this Mac's language or region yet. Try setting the region to United States in System Settings > General > Language & Region."
        case .assetsUnavailable:
            return "Apple Intelligence is still getting ready. Try again in a little while."
        case .rateLimited:
            return "I'm a little busy. Try again in a moment."
        default:
            break
        }
    }
    let localized = error as? LocalizedError
    return [localized?.errorDescription, localized?.failureReason]
        .compactMap { $0 }.joined(separator: " ")
        .ifEmpty(error.localizedDescription)
}

extension String {
    func ifEmpty(_ other: String) -> String { isEmpty ? other : self }
}

/**
 * Given: an ask request.
 * Approach: prepend the schedule to the question and stream the answer. If
 * the conversation outgrows the context window, start fresh and retry once.
 * If generation fails for another reason while tools are on, retry once
 * without tools, since a bad tool schema fails every request.
 */
@MainActor
func answer(id: String, text: String, context: String) async {
    currentId = id
    let prompt = context.isEmpty ? text : "\(context)\n\nUser: \(text)"
    for attempt in 0..<2 {
        do {
            var latest = ""
            // A low temperature keeps the small model close to the schedule it was given.
            for try await snapshot in session.streamResponse(to: prompt, options: GenerationOptions(temperature: 0.2)) {
                latest = snapshot.content
                emit(["id": id, "type": "chunk", "text": latest])
            }
            emit(["id": id, "type": "done", "text": latest])
            return
        } catch let error as LanguageModelSession.GenerationError {
            log("generation failed (tools \(useTools ? "on" : "off")): \(String(reflecting: error))")
            switch error {
            case .guardrailViolation:
                emit(["id": id, "type": "done", "text": "Sorry, I can't help with that one."])
                return
            case .exceededContextWindowSize where attempt == 0:
                session = freshSession()
            case .unsupportedLanguageOrLocale, .assetsUnavailable, .rateLimited:
                emit(["id": id, "type": "error", "message": explain(error)])
                return
            default:
                if attempt == 0 && useTools {
                    useTools = false
                    session = freshSession()
                    continue
                }
                emit(["id": id, "type": "error", "message": explain(error)])
                return
            }
        } catch {
            log("request failed: \(String(reflecting: error))")
            emit(["id": id, "type": "error", "message": explain(error)])
            return
        }
    }
}

for try await line in FileHandle.standardInput.bytes.lines {
    guard let data = line.data(using: .utf8),
          let request = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
          let type = request["type"] as? String else { continue }
    let id = request["id"] as? String ?? ""

    switch type {
    case "status":
        if let reason = availabilityReason() {
            emit(["id": id, "type": "status", "available": false, "reason": reason])
        } else {
            emit(["id": id, "type": "status", "available": true])
        }
    case "hotkey":
        if request["on"] as? Bool == true { hotkey.start() }
    case "listen":
        listener.start()
    case "stopListening":
        listener.stop()
    case "reset":
        session = freshSession()
    case "ask":
        if let reason = availabilityReason() {
            emit(["id": id, "type": "error", "message": reason])
            continue
        }
        allowedTools = Set(request["tools"] as? [String] ?? [])
        await answer(id: id,
                     text: request["text"] as? String ?? "",
                     context: request["context"] as? String ?? "")
    default:
        continue
    }
}
