import AVFoundation
import Foundation
import Speech

/*
 * Turns speech into text with Apple's speech recognizer, on the Mac when the
 * language supports it.
 *
 * Given: a "listen" request.
 * Approach: stream microphone audio into a recognition request and report
 * what has been heard so far. Listening ends after a short pause once
 * something was said, after a longer silence if nothing was, after 20
 * seconds, or on a "stopListening" request.
 *   {"type":"listening"}                  microphone is on
 *   {"type":"level","value":0.4}          loudness 0...1, a few times a second
 *   {"type":"heard","text":"...","final":false}
 *   {"type":"heard","text":"...","final":true}   may be empty
 *   {"type":"listenError","message":"..."}
 */
final class Listener: @unchecked Sendable {
    private let queue = DispatchQueue(label: "bit-ai.listener")
    private let engine = AVAudioEngine()
    private var request: SFSpeechAudioBufferRecognitionRequest?
    private var task: SFSpeechRecognitionTask?
    private var latest = ""
    private var stopWork: DispatchWorkItem?
    private var finished = true
    private var lastLevel = Date.distantPast

    func start() {
        queue.async { self.begin() }
    }

    func stop() {
        queue.async { self.finish() }
    }

    // MARK: - Permissions

    private func begin() {
        guard finished else { return }
        SFSpeechRecognizer.requestAuthorization { status in
            guard status == .authorized else {
                emit(["type": "listenError", "message": "Allow Bit to use Speech Recognition in System Settings > Privacy & Security."])
                return
            }
            AVCaptureDevice.requestAccess(for: .audio) { granted in
                guard granted else {
                    emit(["type": "listenError", "message": "Allow Bit to use the microphone in System Settings > Privacy & Security."])
                    return
                }
                self.queue.async { self.record() }
            }
        }
    }

    // MARK: - Recording

    private func record() {
        guard finished else { return }
        guard let recognizer = SFSpeechRecognizer(locale: Locale.current) ?? SFSpeechRecognizer(locale: Locale(identifier: "en-US")),
              recognizer.isAvailable else {
            emit(["type": "listenError", "message": "Speech recognition isn't available right now."])
            return
        }
        let request = SFSpeechAudioBufferRecognitionRequest()
        request.shouldReportPartialResults = true
        // Keep the audio on this Mac whenever the language allows it.
        if recognizer.supportsOnDeviceRecognition { request.requiresOnDeviceRecognition = true }
        self.request = request
        latest = ""
        finished = false

        let input = engine.inputNode
        let format = input.outputFormat(forBus: 0)
        input.removeTap(onBus: 0)
        input.installTap(onBus: 0, bufferSize: 1024, format: format) { [weak self] buffer, _ in
            request.append(buffer)
            self?.reportLevel(buffer)
        }
        do {
            engine.prepare()
            try engine.start()
        } catch {
            input.removeTap(onBus: 0)
            finished = true
            emit(["type": "listenError", "message": "Couldn't start the microphone."])
            return
        }

        task = recognizer.recognitionTask(with: request) { [weak self] result, error in
            guard let self else { return }
            self.queue.async {
                if let result {
                    self.latest = result.bestTranscription.formattedString
                    if result.isFinal { self.done(); return }
                    emit(["type": "heard", "text": self.latest, "final": false])
                    // A short pause after speaking ends the question.
                    self.scheduleStop(after: 1.4)
                } else if error != nil {
                    self.done()
                }
            }
        }
        emit(["type": "listening"])
        // Nothing said at all: give up after a while.
        scheduleStop(after: 6)
        queue.asyncAfter(deadline: .now() + 20) { [weak self] in self?.finish() }
    }

    private func scheduleStop(after seconds: Double) {
        stopWork?.cancel()
        let work = DispatchWorkItem { [weak self] in self?.finish() }
        stopWork = work
        queue.asyncAfter(deadline: .now() + seconds, execute: work)
    }

    /** Stops the microphone and lets the recognizer deliver its final text. */
    private func finish() {
        guard !finished, request != nil else { return }
        engine.stop()
        engine.inputNode.removeTap(onBus: 0)
        request?.endAudio()
        // If the recognizer never sends a final result, report what we have.
        queue.asyncAfter(deadline: .now() + 1.5) { [weak self] in self?.done() }
    }

    private func done() {
        guard !finished else { return }
        finished = true
        stopWork?.cancel()
        if engine.isRunning {
            engine.stop()
            engine.inputNode.removeTap(onBus: 0)
        }
        task?.cancel()
        task = nil
        request = nil
        emit(["type": "heard", "text": latest, "final": true])
    }

    /** Sends the loudness of the newest audio, at most ten times a second, for Bit's listening face. */
    private func reportLevel(_ buffer: AVAudioPCMBuffer) {
        let now = Date()
        guard now.timeIntervalSince(lastLevel) > 0.1, let data = buffer.floatChannelData?[0] else { return }
        lastLevel = now
        let count = Int(buffer.frameLength)
        guard count > 0 else { return }
        var sum: Float = 0
        for i in 0..<count { sum += data[i] * data[i] }
        let rms = (sum / Float(count)).squareRoot()
        let level = min(1, max(0, (20 * log10(max(rms, 1e-6)) + 50) / 40))
        emit(["type": "level", "value": Double(level)])
    }
}

let listener = Listener()
