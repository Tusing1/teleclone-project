import Foundation

// CallKit controls admission. Existing StudyGram WebRTC still owns signaling and media.
struct StudyCallState {
    enum Phase { case ringing, checking, awaitingAudio, joining, connected }
    let notice: StudyNotice
    let owner: String
    private(set) var phase: Phase = .ringing
    var id: UUID { UUID(uuidString:notice.event)! }

    init?(_ data:[AnyHashable:Any], owner:String, binding:String, now:TimeInterval) {
        guard UUID(uuidString:owner) != nil, data["direct"] as? Bool == true,
              let info = StudyNotice(data,binding:binding), info.route(at:now)?["call"] != nil else { return nil }
        notice = info
        self.owner = owner
    }
    func canRecover(owner:String,event:String,locked:Bool,busy:Bool,now:TimeInterval) -> Bool {
        phase == .ringing && !locked && !busy && self.owner == owner && notice.event == event &&
            notice.route(at:now)?["call"] == event
    }
    mutating func transition(_ next:Phase, at now:TimeInterval) -> Bool {
        guard now < notice.expires else { return false }
        switch (phase,next) {
        case (.ringing,.checking),(.checking,.awaitingAudio),(.awaitingAudio,.joining),(.joining,.connected):
            phase = next
            return true
        default: return false
        }
    }
    func permits(owner:String,event:String,locked:Bool,now:TimeInterval) -> Bool {
        self.owner == owner && notice.event == event && !locked && phase == .joining && now < notice.expires
    }
}

// Accessed only on the main dispatch queue. A late reply cannot complete twice.
final class StudyCallReport {
    private var callback:(()->Void)?
    init(_ callback:@escaping ()->Void) { self.callback = callback }
    var finished:Bool { callback == nil }
    func complete() {
        let notify = callback
        callback = nil
        notify?()
    }
}
