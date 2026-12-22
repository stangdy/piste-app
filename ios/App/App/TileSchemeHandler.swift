import Foundation
import WebKit

/// Map tiles for the web view, served by the app itself so the map's own workers fetch them directly.
/// The page asks for `mapiste-tile://host/path` (see app/views/stored-maps.ts) in place of `https://host/path`.
/// Tiles saved for offline use come first, then ones seen lately, then the web.
final class TileSchemeHandler: NSObject, WKURLSchemeHandler {
    static let scheme = "mapiste-tile"
    /// How many tiles seen lately to keep, and how often to check.
    private static let seenLimit = 3000
    private static let checkEvery = 200

    /// Saved maps, written by app/platform/native.ts (Library/NoCloud/maps).
    private let saved: URL
    /// Tiles seen lately. In Caches, so the phone may clear them when short of space.
    private let seen: URL
    private let session: URLSession
    private let disk = DispatchQueue(label: "tiles.disk", qos: .userInitiated, attributes: .concurrent)
    /// Requests the web view still wants, touched only on the main thread, where WebKit calls.
    private var active = Set<ObjectIdentifier>()
    private var running: [ObjectIdentifier: URLSessionDataTask] = [:]
    private var keptSince = 0

    override init() {
        let library = FileManager.default.urls(for: .libraryDirectory, in: .userDomainMask)[0]
        saved = library.appendingPathComponent("NoCloud/maps", isDirectory: true)
        seen = FileManager.default.urls(for: .cachesDirectory, in: .userDomainMask)[0].appendingPathComponent("seen-tiles", isDirectory: true)
        try? FileManager.default.createDirectory(at: seen, withIntermediateDirectories: true)
        let configuration = URLSessionConfiguration.default
        configuration.httpMaximumConnectionsPerHost = 8
        configuration.urlCache = nil
        session = URLSession(configuration: configuration)
        super.init()
    }

    func webView(_ webView: WKWebView, start task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        guard let asked = task.request.url, let address = Self.webAddress(asked.absoluteString), let web = URL(string: address) else {
            return task.didFailWithError(URLError(.badURL))
        }
        active.insert(id)
        let name = Self.fileName(address)
        disk.async {
            let found = (try? Data(contentsOf: self.saved.appendingPathComponent(name))) ?? (try? Data(contentsOf: self.seen.appendingPathComponent(name)))
            if let found {
                return DispatchQueue.main.async { self.answer(task, id, asked, 200, found) }
            }
            DispatchQueue.main.async { self.download(task, id, asked, web, name) }
        }
    }

    func webView(_ webView: WKWebView, stop task: WKURLSchemeTask) {
        let id = ObjectIdentifier(task)
        active.remove(id)
        running.removeValue(forKey: id)?.cancel()
    }

    private func download(_ task: WKURLSchemeTask, _ id: ObjectIdentifier, _ asked: URL, _ web: URL, _ name: String) {
        guard active.contains(id) else { return }
        let fetch = session.dataTask(with: web) { data, response, error in
            let status = (response as? HTTPURLResponse)?.statusCode ?? 0
            if status == 200, let data { self.keep(data, name) }
            DispatchQueue.main.async {
                self.running.removeValue(forKey: id)
                if let data, error == nil { self.answer(task, id, asked, status, data) } else { self.fail(task, id, error ?? URLError(.unknown)) }
            }
        }
        running[id] = fetch
        fetch.resume()
    }

    private func answer(_ task: WKURLSchemeTask, _ id: ObjectIdentifier, _ asked: URL, _ status: Int, _ data: Data) {
        guard active.remove(id) != nil else { return }
        let headers = [
            "Content-Type": Self.kind(data),
            "Content-Length": String(data.count),
            // The page is on capacitor://localhost, so this is another origin.
            "Access-Control-Allow-Origin": "*",
            "Cache-Control": "no-store",
        ]
        guard let response = HTTPURLResponse(url: asked, statusCode: status, httpVersion: "HTTP/1.1", headerFields: headers) else { return }
        task.didReceive(response)
        task.didReceive(data)
        task.didFinish()
    }

    private func fail(_ task: WKURLSchemeTask, _ id: ObjectIdentifier, _ error: Error) {
        guard active.remove(id) != nil else { return }
        task.didFailWithError(error)
    }

    private func keep(_ data: Data, _ name: String) {
        disk.async(flags: .barrier) {
            try? data.write(to: self.seen.appendingPathComponent(name), options: .atomic)
            self.keptSince += 1
            guard self.keptSince >= Self.checkEvery else { return }
            self.keptSince = 0
            let keys: [URLResourceKey] = [.contentModificationDateKey]
            guard let files = try? FileManager.default.contentsOfDirectory(at: self.seen, includingPropertiesForKeys: keys), files.count > Self.seenLimit else { return }
            let oldest = files.sorted {
                let date = { (url: URL) in (try? url.resourceValues(forKeys: Set(keys)).contentModificationDate) ?? .distantPast }
                return date($0) < date($1)
            }
            for file in oldest.prefix(files.count - Self.seenLimit) { try? FileManager.default.removeItem(at: file) }
        }
    }

    /// mapiste-tile://host/path?query → https://host/path?query, otherwise exactly as asked, so names match.
    static func webAddress(_ url: String) -> String? {
        let prefix = scheme + "://"
        guard url.hasPrefix(prefix) else { return nil }
        return "https://" + url.dropFirst(prefix.count)
    }

    /// The same name as tileFileName in core/tiles.ts, so saved maps are found.
    static func fileName(_ url: String) -> String {
        var a: UInt32 = 0x811c_9dc5
        var b: UInt32 = 0x0100_0193 ^ UInt32(truncatingIfNeeded: url.utf16.count)
        for code in url.utf16 {
            a = (a ^ UInt32(code)) &* 0x0100_0193
            b = (b ^ UInt32(code)) &* 0x5bd1_e995
            b ^= b >> 15
        }
        return String(format: "%08x%08x.tile", a, b)
    }

    /// Images by their first bytes; anything else is vector map data.
    static func kind(_ data: Data) -> String {
        let start = [UInt8](data.prefix(12))
        if start.starts(with: [0x89, 0x50, 0x4e, 0x47]) { return "image/png" }
        if start.starts(with: [0xff, 0xd8, 0xff]) { return "image/jpeg" }
        if start.count >= 12, start[0...3] == [0x52, 0x49, 0x46, 0x46], start[8...11] == [0x57, 0x45, 0x42, 0x50] { return "image/webp" }
        return "application/x-protobuf"
    }
}
