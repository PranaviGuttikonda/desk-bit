// swift-tools-version:6.0
import PackageDescription

let package = Package(
    name: "BitAI",
    platforms: [.macOS("26.0")],
    targets: [
        .executableTarget(name: "bit-ai", path: "Sources/BitAI")
    ],
    swiftLanguageModes: [.v5]
)
