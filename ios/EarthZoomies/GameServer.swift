import Foundation

/// Hands the game's files to the web view from an address on this phone.
///
/// The address is the one the Mac app uses, so the game behaves the same in both and a Google key that
/// is limited to that address works here too. Nothing outside the phone can reach it.
final class GameServer {
    static let preferredPort: UInt16 = 41837

    private let folder: URL
    private var listener: Int32 = -1
    private let requests = DispatchQueue(label: "game-files", qos: .userInitiated, attributes: .concurrent)
    private(set) var port: UInt16 = 0

    init(folder: URL) {
        self.folder = folder.standardizedFileURL
    }

    var address: URL { URL(string: "http://127.0.0.1:\(port)/")! }

    /// Opens the address, or opens it again: iOS takes it away while the app sleeps.
    func start() throws {
        stop()
        // The same address each time keeps the player's settings, which belong to it.
        let wanted = port == 0 ? GameServer.preferredPort : port
        listener = GameServer.listen(on: wanted)
        if listener < 0, port == 0 { listener = GameServer.listen(on: 0) }
        guard listener >= 0 else { throw POSIXError(POSIXErrorCode(rawValue: errno) ?? .EADDRINUSE) }
        port = GameServer.port(of: listener)

        let socket = listener
        let thread = Thread { [weak self] in
            while true {
                let client = accept(socket, nil, nil)
                if client < 0 {
                    if errno == EINTR || errno == ECONNABORTED { continue }
                    return
                }
                guard let self else { close(client); return }
                self.requests.async { self.answer(client) }
            }
        }
        thread.name = "game-server"
        thread.qualityOfService = .userInitiated
        thread.start()
    }

    func stop() {
        guard listener >= 0 else { return }
        shutdown(listener, SHUT_RDWR)
        close(listener)
        listener = -1
    }

    private static func listen(on port: UInt16) -> Int32 {
        let descriptor = socket(AF_INET, SOCK_STREAM, 0)
        guard descriptor >= 0 else { return -1 }
        var yes: Int32 = 1
        setsockopt(descriptor, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        var name = sockaddr_in()
        name.sin_len = UInt8(MemoryLayout<sockaddr_in>.size)
        name.sin_family = sa_family_t(AF_INET)
        name.sin_port = port.bigEndian
        name.sin_addr.s_addr = inet_addr("127.0.0.1")
        let bound = withUnsafePointer(to: &name) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) {
                bind(descriptor, $0, socklen_t(MemoryLayout<sockaddr_in>.size))
            }
        }
        guard bound == 0, Darwin.listen(descriptor, 64) == 0 else {
            close(descriptor)
            return -1
        }
        return descriptor
    }

    private static func port(of descriptor: Int32) -> UInt16 {
        var name = sockaddr_in()
        var length = socklen_t(MemoryLayout<sockaddr_in>.size)
        _ = withUnsafeMutablePointer(to: &name) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { getsockname(descriptor, $0, &length) }
        }
        return UInt16(bigEndian: name.sin_port)
    }

    // One request, one answer, then the line is closed. On the same phone a new one costs nothing.
    private func answer(_ client: Int32) {
        defer { close(client) }
        var yes: Int32 = 1
        setsockopt(client, SOL_SOCKET, SO_NOSIGPIPE, &yes, socklen_t(MemoryLayout<Int32>.size))
        var patience = timeval(tv_sec: 20, tv_usec: 0)
        setsockopt(client, SOL_SOCKET, SO_RCVTIMEO, &patience, socklen_t(MemoryLayout<timeval>.size))
        setsockopt(client, SOL_SOCKET, SO_SNDTIMEO, &patience, socklen_t(MemoryLayout<timeval>.size))

        guard let head = readHead(client) else { return }
        let words = head.prefix(while: { $0 != "\r\n" }).split(separator: " ")
        guard words.count >= 2, words[0] == "GET" || words[0] == "HEAD" else {
            send(client, status: "405 Method Not Allowed")
            return
        }
        guard let file = file(for: String(words[1])), let handle = try? FileHandle(forReadingFrom: file),
              let size = try? handle.seekToEnd() else {
            send(client, status: "404 Not Found")
            return
        }
        defer { try? handle.close() }
        try? handle.seek(toOffset: 0)
        guard send(client, status: "200 OK", type: GameServer.type(of: file), length: size) else { return }
        if words[0] == "HEAD" { return }
        // In pieces, so that a big file never sits in memory whole.
        while let piece = autoreleasepool(invoking: { try? handle.read(upToCount: 256 * 1024) }), !piece.isEmpty {
            guard write(client, piece) else { return }
        }
    }

    private func readHead(_ client: Int32) -> String? {
        var bytes = Data()
        var piece = [UInt8](repeating: 0, count: 4096)
        while bytes.count < 64 * 1024 {
            let count = recv(client, &piece, piece.count, 0)
            guard count > 0 else { return nil }
            bytes.append(contentsOf: piece[0..<count])
            if bytes.range(of: Data("\r\n\r\n".utf8)) != nil { return String(decoding: bytes, as: UTF8.self) }
        }
        return nil
    }

    private func file(for target: String) -> URL? {
        let path = target.prefix(while: { $0 != "?" && $0 != "#" })
        guard let plain = String(path).removingPercentEncoding, plain.hasPrefix("/"), !plain.contains("\0") else { return nil }
        let file = folder.appendingPathComponent(plain == "/" ? "index.html" : String(plain.dropFirst())).standardizedFileURL
        var isFolder: ObjCBool = false
        guard file.path.hasPrefix(folder.path + "/"),
              FileManager.default.fileExists(atPath: file.path, isDirectory: &isFolder), !isFolder.boolValue else { return nil }
        return file
    }

    @discardableResult
    private func send(_ client: Int32, status: String, type: String = "text/plain; charset=utf-8", length: UInt64 = 0) -> Bool {
        // The files are on the phone already. A second copy in the web view's cache would only cost room,
        // and could outlive an update of the app.
        let lines = ["HTTP/1.1 \(status)", "Content-Type: \(type)", "Content-Length: \(length)",
                     "Cache-Control: no-store", "X-Content-Type-Options: nosniff", "Connection: close", "", ""]
        return write(client, Data(lines.joined(separator: "\r\n").utf8))
    }

    private func write(_ client: Int32, _ data: Data) -> Bool {
        data.withUnsafeBytes { bytes in
            var sent = 0
            while sent < bytes.count {
                let count = Darwin.send(client, bytes.baseAddress! + sent, bytes.count - sent, 0)
                if count < 0, errno == EINTR { continue }
                guard count > 0 else { return false }
                sent += count
            }
            return true
        }
    }

    private static func type(of file: URL) -> String {
        switch file.pathExtension.lowercased() {
        case "html": return "text/html; charset=utf-8"
        case "js", "mjs": return "text/javascript; charset=utf-8"
        case "css": return "text/css; charset=utf-8"
        case "json", "geojson": return "application/json; charset=utf-8"
        case "wasm": return "application/wasm"
        case "png": return "image/png"
        case "jpg", "jpeg": return "image/jpeg"
        case "webp": return "image/webp"
        case "gif": return "image/gif"
        case "svg": return "image/svg+xml"
        case "mp3": return "audio/mpeg"
        case "glb": return "model/gltf-binary"
        case "woff2": return "font/woff2"
        case "woff": return "font/woff"
        case "xml": return "application/xml"
        case "txt", "md", "glsl": return "text/plain; charset=utf-8"
        default: return "application/octet-stream"
        }
    }
}
