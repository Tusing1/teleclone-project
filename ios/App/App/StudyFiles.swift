import Foundation
import Capacitor
import CryptoKit

// One immutable file per account and attachment, published only when complete.
// Names and URLs from chat messages are never interpreted as filesystem paths.
@objc(StudyFilesPlugin)
public final class StudyFilesPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StudyFilesPlugin"
    public let jsName = "StudyFiles"
    public let pluginMethods: [CAPPluginMethod] = [CAPPluginMethod(name: "file", returnType: CAPPluginReturnPromise)]
    private let queue = DispatchQueue(label: "app.studygram.files", qos: .utility)
    private let fm = FileManager.default
    private let chunk = 262144
    private enum Failure: Error { case invalid }
    private var pending = [String: (size: Int, offset: Int)]()
    private var cleaned = Set<String>()

    private func key(_ url: String) -> String {
        SHA256.hash(data: Data(url.utf8)).map { String(format: "%02x", $0) }.joined()
    }
    private func folder(_ owner: String) throws -> URL {
        guard let id = UUID(uuidString: owner) else { throw Failure.invalid }
        var dir = try fm.url(for: .applicationSupportDirectory, in: .userDomainMask,
                             appropriateFor: nil, create: true)
            .appendingPathComponent("StudyGramFiles").appendingPathComponent(id.uuidString)
        if !cleaned.contains(dir.path) {
            try fm.createDirectory(at: dir, withIntermediateDirectories: true, attributes: [
                .protectionKey: FileProtectionType.completeUntilFirstUserAuthentication
            ])
            var values = URLResourceValues()
            values.isExcludedFromBackup = true
            try dir.setResourceValues(values)
            for entry in try fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
                where entry.pathExtension == "part" {
                try? fm.removeItem(at: entry)
            }
            cleaned.insert(dir.path)
        }
        return dir
    }
    private func metadata(_ file: URL) throws -> ([String: Any], Int, Int) {
        let handle = try FileHandle(forReadingFrom: file)
        defer { try? handle.close() }
        guard let prefix = try handle.read(upToCount: 8), prefix.count == 8,
              let n = Int(String(decoding: prefix, as: UTF8.self)), (1...65536).contains(n),
              let json = try handle.read(upToCount: n), json.count == n,
              let meta = try JSONSerialization.jsonObject(with: json) as? [String: Any],
              let size = meta["size"] as? Int, (0...2147483647).contains(size),
              let url = meta["url"] as? String,
              key(url) == file.deletingPathExtension().lastPathComponent,
              try handle.seekToEnd() == UInt64(8+n+size) else { throw Failure.invalid }
        return (meta,8+n,size)
    }
    @objc func file(_ call: CAPPluginCall) {
        queue.async {
            do { call.resolve(try self.performFile(call)) }
            catch { call.reject("StudyGram could not access this offline file.") }
        }
    }
    private func performFile(_ call: CAPPluginCall) throws -> [String: Any] {
        guard let owner = call.getString("owner"), let op = call.getString("op") else { throw Failure.invalid }
        let dir = try folder(owner)
        if op == "list" {
            let items = try fm.contentsOfDirectory(at: dir, includingPropertiesForKeys: nil)
                .filter { $0.pathExtension == "saved" }
            return ["files": items.compactMap { try? metadata($0).0 }]
        }
        guard let url = call.getString("url"), !url.isEmpty, url.utf8.count <= 32768 else { throw Failure.invalid }
        let stem = dir.appendingPathComponent(key(url))
        let file = stem.appendingPathExtension("saved"), temp = stem.appendingPathExtension("part")
        let path = temp.path
        let offset = call.getInt("offset") ?? -1
        switch op {
        case "info":
            guard fm.fileExists(atPath: file.path) else { return [:] }
            return ["meta": try metadata(file).0]
        case "read":
            let (meta,header,size) = try metadata(file)
            guard offset >= 0, offset < size else { throw Failure.invalid }
            let handle = try FileHandle(forReadingFrom: file)
            defer { try? handle.close() }
            try handle.seek(toOffset: UInt64(header+offset))
            let length = min(chunk,size-offset)
            guard let bytes = try handle.read(upToCount: length), bytes.count == length else { throw Failure.invalid }
            return ["data":bytes.base64EncodedString(), "meta":meta]
        case "start":
            guard let size = call.getInt("size"), (0...2147483647).contains(size),
                  let date = call.getDouble("cachedAt"), date.isFinite,
                  let name = call.getString("name"), let type = call.getString("type") else { throw Failure.invalid }
            let info: [String:Any] = ["name":name,"url":url,"type":type,"size":size,"cachedAt":date,"savedOffline":true]
            let json = try JSONSerialization.data(withJSONObject: info)
            guard json.count <= 65536 else { throw Failure.invalid }
            var data = Data(String(format: "%08d",json.count).utf8)
            data.append(json)
            try data.write(to: temp, options: [.atomic,.completeFileProtectionUntilFirstUserAuthentication])
            pending[path] = (size,0)
        case "append":
            guard let state = pending[path], offset == state.offset,
                  let text = call.getString("data"), text.utf8.count <= 349528,
                  let bytes = Data(base64Encoded: text), !bytes.isEmpty,
                  bytes.count == min(chunk,state.size-offset) else { throw Failure.invalid }
            let handle = try FileHandle(forWritingTo: temp)
            defer { try? handle.close() }
            try handle.seekToEnd()
            try handle.write(contentsOf: bytes)
            pending[path] = (state.size,offset+bytes.count)
        case "finish":
            guard let state = pending[path], state.offset == state.size,
                  try metadata(temp).2 == state.size else { throw Failure.invalid }
            if fm.fileExists(atPath:file.path) { _ = try fm.replaceItemAt(file, withItemAt:temp) }
            else { try fm.moveItem(at:temp,to:file) }
            pending[path] = nil
        case "abort", "remove":
            pending[path] = nil
            if fm.fileExists(atPath:path) { try fm.removeItem(at:temp) }
            if op == "remove", fm.fileExists(atPath:file.path) { try fm.removeItem(at:file) }
        default: throw Failure.invalid
        }
        return [:]
    }
}
