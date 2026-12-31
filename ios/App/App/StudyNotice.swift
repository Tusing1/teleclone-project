import Foundation

// Only an opaque account binding and IDs from our server are routed. No push URLs or commands.
struct StudyNotice: Equatable {
    let binding: String
    let chat: String
    let event: String
    let kind: String
    let expires: TimeInterval

    init?(_ data: [AnyHashable: Any], binding: String) {
        func id(_ key: String) -> String? {
            guard let value = data[key] as? String, let uuid = UUID(uuidString: value),
                  uuid.uuidString.lowercased() == value else { return nil }
            return value
        }
        guard id("binding") == binding, let chat = id("conversation"), let event = id("event"),
              let kind = data["kind"] as? String, ["call","message","ended"].contains(kind),
              let expires = data["expires"] as? NSNumber, expires.doubleValue.isFinite else { return nil }
        self.binding = binding
        self.chat = chat
        self.event = event
        self.kind = kind
        self.expires = expires.doubleValue
    }
    func route(at now: TimeInterval) -> [String: String]? {
        guard kind != "ended" else { return nil }
        var result = ["chat":chat]
        // An expired call may open its history, never an answer action.
        if kind == "call" && now < expires && expires-now <= 50 { result["call"] = event }
        return result
    }
}
