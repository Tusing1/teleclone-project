import UIKit
import Capacitor
import AVFoundation
import CallKit
import PushKit

final class StudyCalls: NSObject, PKPushRegistryDelegate, CXProviderDelegate {
    static let shared = StudyCalls()
    private var registry: PKPushRegistry?
    private var token: String?
    private var call: StudyCallState?
    private var answering: CXAnswerCallAction?
    private var muting: CXSetMutedCallAction?
    private var commands = [[String:String]]()
    private var timeout: DispatchWorkItem?
    private var ended = [UUID:Date]()
    private var audioReady = false
    var occupied = false
    var ownsSession: Bool { call?.phase == .joining || call?.phase == .connected }
    private var now: TimeInterval { Date().timeIntervalSince1970 }
    private var enabled: Bool { Bundle.main.object(forInfoDictionaryKey:"StudyGramCallKit") as? String == "enabled" }
    private lazy var provider: CXProvider = {
        let options = CXProviderConfiguration()
        options.supportsVideo = false
        options.supportedHandleTypes = [.generic]
        options.maximumCallGroups = 1
        options.maximumCallsPerCallGroup = 1
        options.includesCallsInRecents = false
        options.ringtoneSound = "sg_call.wav"
        let service = CXProvider(configuration:options)
        service.setDelegate(self,queue:.main)
        return service
    }()

    #if targetEnvironment(simulator) && DEBUG
    // An explicitly launched, isolated Simulator can exercise the real CXProvider
    // callback without credentials, a push, a network call or a microphone.
    func checkLocalInvitation() {
        let directory = FileManager.default.temporaryDirectory
        func mark(_ name:String) {
            try? Data(name.utf8).write(to:directory.appendingPathComponent("local-call-"+name),options:.atomic)
        }
        mark("launched")
        guard !enabled, call == nil, StudyApplePlugin.registration.isEmpty else { mark("blocked");return }
        let binding = UUID().uuidString.lowercased()
        let event = UUID().uuidString.lowercased()
        let data:[AnyHashable:Any] = ["binding":binding,"event":event,"direct":true,"kind":"call",
            "conversation":UUID().uuidString.lowercased(),"expires":now+40]
        guard let state = StudyCallState(data,owner:UUID().uuidString.lowercased(),binding:binding,now:now) else { return }
        mark("validated")
        report(state) {
            guard self.call?.id == state.id, self.call?.phase == .ringing else { mark("unavailable");return }
            mark("reported")
            DispatchQueue.main.asyncAfter(deadline:.now()+15) {
                self.remoteEnd(event)
                if self.call == nil && !self.ownsSession && self.ended[state.id] != nil {
                    mark("ended")
                }
            }
        }
    }
    #endif

    func start() {
        guard enabled, StudyApplePlugin.registration["owner"] != nil, registry == nil else { return }
        _ = provider
        let r = PKPushRegistry(queue:.main)
        registry = r
        r.delegate = self
        r.desiredPushTypes = [.voIP]
    }
    func stop() {
        finish(.failed)
        commands.removeAll()
        token = nil
        registry?.desiredPushTypes = []
        registry?.delegate = nil
        registry = nil
    }
    func pushRegistry(_ registry:PKPushRegistry,didUpdate pushCredentials:PKPushCredentials,for type:PKPushType) {
        guard type == .voIP, self.registry === registry else { return }
        token = pushCredentials.token.map { String(format:"%02x",$0) }.joined()
        StudyApplePlugin.current?.notifyListeners("voip",data:[:])
    }
    func pushRegistry(_ registry:PKPushRegistry,didInvalidatePushTokenFor type:PKPushType) {
        guard type == .voIP, self.registry === registry else { return }
        token = ""
        StudyApplePlugin.current?.notifyListeners("voip",data:[:])
    }
    func pushRegistry(_ registry:PKPushRegistry,didReceiveIncomingPushWith payload:PKPushPayload,
                      for type:PKPushType,completion:@escaping ()->Void) {
        guard type == .voIP else { completion();return }
        let record = StudyApplePlugin.registration
        let next = StudyCallState(payload.dictionaryPayload,owner:record["owner"] ?? "",
                                  binding:record["binding"] ?? "",now:now)
        report(next,completion:completion)
    }
    // Every VoIP push is reported before waiting on JavaScript, auth, or a network request.
    func report(_ next:StudyCallState?,completion:@escaping ()->Void) {
        let id = next?.id ?? UUID()
        ended = ended.filter { $0.value.timeIntervalSinceNow > -60 }
        let accept = next != nil && !occupied && call == nil && ended[id] == nil
        if accept { call = next }
        let update = CXCallUpdate()
        update.remoteHandle = CXHandle(type:.generic,value:"StudyGram")
        update.localizedCallerName = "StudyGram voice call"
        update.supportsHolding = false
        update.supportsGrouping = false
        update.supportsUngrouping = false
        update.supportsDTMF = false
        // A missing system callback must not leave the app busy indefinitely.
        // The callback and watchdog both run on main, with a single completion.
        let result = StudyCallReport(completion)
        let guardTimer = DispatchWorkItem { [weak self] in
            guard !result.finished else { return }
            if accept, self?.call?.id == id, self?.call?.phase == .ringing {
                self?.finish(.failed)
            }
            #if targetEnvironment(simulator) && DEBUG
            let marker = FileManager.default.temporaryDirectory.appendingPathComponent("local-call-timeout")
            try? Data("timeout".utf8).write(to:marker,options:.atomic)
            #endif
            result.complete()
        }
        DispatchQueue.main.asyncAfter(deadline:.now()+8,execute:guardTimer)
        provider.reportNewIncomingCall(with:id,update:update) { error in
            DispatchQueue.main.async {
                guardTimer.cancel()
                defer { result.complete() }
                guard accept, self.call?.id == id else {
                    if error == nil && self.call?.id != id {
                        self.provider.reportCall(with:id,endedAt:Date(),reason:.failed)
                    }
                    return
                }
                guard error == nil,let state = self.call else {
                    self.clear();return
                }
                self.signal("ring",state)
                let deadline = DispatchWorkItem { [weak self] in
                    if self?.call?.id == id && self?.call?.phase != .connected { self?.finish(.unanswered) }
                }
                self.timeout = deadline
                DispatchQueue.main.asyncAfter(deadline:.now()+max(0,state.notice.expires-self.now),execute:deadline)
            }
        }
    }
    private func signal(_ action:String,_ state:StudyCallState) {
        commands.append(["owner":state.owner,"event":state.notice.event,"chat":state.notice.chat,"action":action])
        if commands.count > 16 { commands.removeFirst() }
        StudyApplePlugin.current?.notifyListeners("systemCall",data:[:])
    }
    func remoteEnd(_ event:String) {
        guard let id = UUID(uuidString:event) else { return }
        ended[id] = Date()
        if ended.count > 100 { ended = ended.filter { $0.value.timeIntervalSinceNow > -60 } }
        if call?.id == id { finish(.remoteEnded) }
    }
    private func clear() {
        if let state = call {
            ended[state.id] = Date()
            commands.removeAll { $0["event"] == state.notice.event }
        }
        timeout?.cancel();timeout = nil
        answering?.fail();answering = nil
        muting?.fail();muting = nil
        call = nil;audioReady = false
    }
    private func finish(_ reason:CXCallEndedReason, report:Bool = true) {
        guard let state = call else { return }
        clear()
        if report { provider.reportCall(with:state.id,endedAt:Date(),reason:reason) }
        signal("cancel",state)
    }
    func providerDidReset(_ provider:CXProvider) { finish(.failed,report:false) }
    func provider(_ provider:CXProvider,perform action:CXAnswerCallAction) {
        guard call?.id == action.callUUID, call?.transition(.checking,at:now) == true, let state = call else {
            action.fail();return
        }
        answering = action
        signal("validate",state)
    }
    func provider(_ provider:CXProvider,perform action:CXEndCallAction) {
        guard let state = call, state.id == action.callUUID else { action.fail();return }
        clear()
        signal("end",state)
        action.fulfill()
    }
    func provider(_ provider:CXProvider,perform action:CXSetMutedCallAction) {
        guard let state = call, state.id == action.callUUID, state.phase == .connected, muting == nil else {
            action.fail();return
        }
        muting = action
        signal(action.isMuted ? "mute" : "unmute",state)
    }
    func provider(_ provider:CXProvider,timedOutPerforming action:CXAction) {
        guard (action as? CXCallAction)?.callUUID == call?.id else { return }
        if answering?.uuid == action.uuid { answering = nil }
        if muting?.uuid == action.uuid { muting = nil }
        finish(.failed)
    }
    func provider(_ provider:CXProvider,didActivate audioSession:AVAudioSession) {
        audioReady = true
        beginIfReady()
    }
    func provider(_ provider:CXProvider,didDeactivate audioSession:AVAudioSession) {
        audioReady = false
        if let state = call, state.phase == .connected { signal("interrupt",state) }
    }
    private func beginIfReady() {
        guard audioReady, call?.transition(.joining,at:now) == true, let state = call else { return }
        signal("join",state)
    }

    func handle(_ request:CAPPluginCall) {
        let op = request.getString("op") ?? ""
        let owner = request.getString("owner") ?? ""
        let event = request.getString("event") ?? ""
        func result(_ ok:Bool) { request.resolve(["ok":ok]) }
        guard !owner.isEmpty, owner == StudyApplePlugin.registration["owner"] else { result(false);return }
        switch op {
        case "token":
            request.resolve(["ok":enabled,"token":token ?? "","known":token != nil]);return
        case "next":
            guard let first = commands.first, first["owner"] == owner else { result(false);return }
            if StudyLock.shared.isLocked && ["validate","join","unmute"].contains(first["action"] ?? "") {
                result(false);return
            }
            request.resolve(commands.removeFirst());return
        case "handled":
            result(call?.notice.event == event || (UUID(uuidString:event).flatMap { ended[$0] }?.timeIntervalSinceNow ?? -61) > -60)
            return
        default: break
        }
        guard let state = call, state.notice.event == event, state.owner == owner else { result(false);return }
        switch op {
        case "ready":
            guard !StudyLock.shared.isLocked, let action = answering, call?.transition(.awaitingAudio,at:now) == true
            else { finish(.failed); result(false); return }
            do {
                try AVAudioSession.sharedInstance().setCategory(.playAndRecord,mode:.voiceChat,options:[.allowBluetoothHFP])
                answering = nil
                action.fulfill()
                beginIfReady()
                result(true)
            } catch { finish(.failed);result(false) }
        case "permit":
            result(audioReady && state.permits(owner:owner,event:event,locked:StudyLock.shared.isLocked,now:now))
        case "connected":
            if call?.transition(.connected,at:now) == true { timeout?.cancel();result(true) }
            else { result(false) }
        case "muted":
            guard let action = muting else { result(false);return }
            muting = nil
            if request.getBool("ok") == true { action.fulfill() } else { action.fail() }
            result(true)
        case "finish": finish(.remoteEnded);result(true)
        case "failed": finish(.failed);result(true)
        default:result(false)
        }
    }
}
