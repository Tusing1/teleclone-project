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
    private var recovery: StudyCallState?
    private var answering: CXAnswerCallAction?
    private var muting: CXSetMutedCallAction?
    private var commands = [[String:String]]()
    private var timeout: DispatchWorkItem?
    private var pendingReset: (() -> Void)?
    private var ended = [UUID:Date]()
    private var audioReady = false
    var occupied = false
    var ownsSession: Bool { call?.phase == .joining || call?.phase == .connected }
    private var now: TimeInterval { Date().timeIntervalSince1970 }
    private var enabled: Bool { Bundle.main.object(forInfoDictionaryKey:"StudyGramCallKit") as? String == "enabled" }
    private var activeProvider: CXProvider?
    private var provider: CXProvider {
        if let existing = activeProvider { return existing }
        let options = CXProviderConfiguration()
        #if targetEnvironment(simulator) && DEBUG
        if self.scenario != "default" { self.configure(options) }
        #else
        self.configure(options)
        #endif
        let service = CXProvider(configuration:options)
        activeProvider = service
        service.setDelegate(self,queue:.main)
        return service
    }
    private func configure(_ options:CXProviderConfiguration) {
        options.supportsVideo = false
        options.supportedHandleTypes = [.generic]
        options.maximumCallGroups = 1
        options.maximumCallsPerCallGroup = 1
        options.includesCallsInRecents = false
        options.ringtoneSound = "sg_call.wav"
    }

    #if targetEnvironment(simulator) && DEBUG
    private var scenario:String {
        guard !enabled, StudyApplePlugin.registration.isEmpty,
              Bundle.main.url(forResource:"simulator-fixture",withExtension:"js") != nil else { return "" }
        return ProcessInfo.processInfo.environment["STUDYGRAM_TEST_INCOMING"] ?? ""
    }
    private let testOwner = "20000000-0000-4000-8000-000000000001"
    private var startedTest = false
    private var epoch = ProcessInfo.processInfo.systemUptime
    private func mark(_ label:String) {
        guard !scenario.isEmpty else { return }
        let ms = Int((ProcessInfo.processInfo.systemUptime-epoch)*1000)
        let file = FileManager.default.temporaryDirectory.appendingPathComponent("probe-\(scenario)-\(label)")
        try? Data("\(ms)".utf8).write(to:file,options:.atomic)
    }
    func prepareTest() {
        guard ["default","studygram"].contains(scenario) else { return }
        mark("launched")
        _ = provider
    }
    func providerDidBegin(_ provider:CXProvider) { mark("provider-ready") }
    func checkLocalInvitation() {
        guard ["default","studygram","dropped"].contains(scenario), !startedTest, call == nil else { return }
        startedTest = true
        let binding = UUID().uuidString.lowercased()
        let event = "20000000-0000-4000-8000-000000000888"
        let data:[AnyHashable:Any] = ["binding":binding,"event":event,"direct":true,"kind":"call",
            "conversation":"20000000-0000-4000-8000-000000000101","expires":now+42]
        guard let state = StudyCallState(data,owner:testOwner,binding:binding,now:now) else { return }
        mark("validated")
        report(state) {
            guard self.call?.id == state.id, self.call?.phase == .ringing else { self.mark("unavailable");return }
            self.mark("reported")
            DispatchQueue.main.asyncAfter(deadline:.now()+16) {
                self.remoteEnd(event)
                if self.call == nil && !self.ownsSession && self.ended[state.id] != nil { self.mark("ended") }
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
        #if targetEnvironment(simulator) && DEBUG
        mark("stopped")
        #endif
        finish(.failed)
        recovery = nil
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
        if accept {
            if let old = recovery { remoteEnd(old.notice.event) }
            call = next
        }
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
        let missingReply: (Bool) -> Void = { [weak self] reset in
            guard !result.finished else { return }
            if accept, let service = self, let state = service.call, state.id == id, state.phase == .ringing {
                service.clear()
                #if targetEnvironment(simulator) && DEBUG
                service.mark(reset ? "interrupted" : "timeout")
                if !reset && service.scenario != "dropped" { service.provider.reportCall(with:id,endedAt:Date(),reason:.failed) }
                #else
                if !reset { service.provider.reportCall(with:id,endedAt:Date(),reason:.failed) }
                #endif
                // Suppress duplicated Realtime invites. Offer a silent foreground
                // prompt only after a fresh server check, never on system refusal.
                service.recovery = state
                service.signal("recover",state)
            }
            result.complete()
        }
        let guardTimer = DispatchWorkItem { missingReply(false) }
        if accept { pendingReset = { missingReply(true) } }
        #if targetEnvironment(simulator) && DEBUG
        if scenario == "dropped" {
            DispatchQueue.main.asyncAfter(deadline:.now()+0.3,execute:guardTimer)
            return
        }
        mark("request")
        #endif
        let service = provider
        DispatchQueue.main.asyncAfter(deadline:.now()+8,execute:guardTimer)
        // CXProvider delivers this block on the configured delegate queue (main).
        // Enqueuing it a second time lets a due timeout overtake a valid reply.
        service.reportNewIncomingCall(with:id,update:update) { error in
            #if targetEnvironment(simulator) && DEBUG
            if let error = error { self.mark("rejected-\((error as NSError).code)") }
            else { self.mark("accepted") }
            #endif
            guardTimer.cancel()
            if accept && self.call?.id == id { self.pendingReset = nil }
            if result.finished {
                if error == nil && self.activeProvider === service && self.call?.id != id {
                    service.reportCall(with:id,endedAt:Date(),reason:.failed)
                }
                if error != nil && self.recovery?.id == id { self.remoteEnd(id.uuidString.lowercased()) }
                return
            }
            defer { result.complete() }
            guard self.activeProvider === service else { return }
            guard accept, self.call?.id == id else {
                if error == nil && self.call?.id != id {
                    service.reportCall(with:id,endedAt:Date(),reason:.failed)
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
        #if targetEnvironment(simulator) && DEBUG
        mark("returned")
        #endif
    }
    private func signal(_ action:String,_ state:StudyCallState) {
        commands.append(["owner":state.owner,"event":state.notice.event,"chat":state.notice.chat,"action":action])
        if commands.count > 16 { commands.removeFirst() }
        StudyApplePlugin.current?.notifyListeners("systemCall",data:[:])
    }
    func remoteEnd(_ event:String) {
        guard let id = UUID(uuidString:event) else { return }
        if let old = recovery, old.id == id {
            recovery = nil
            commands.removeAll { $0["event"] == old.notice.event }
            signal("cancel",old)
        }
        ended[id] = Date()
        if ended.count > 100 { ended = ended.filter { $0.value.timeIntervalSinceNow > -60 } }
        if call?.id == id { finish(.remoteEnded) }
    }
    private func clear() {
        pendingReset = nil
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
    func providerDidReset(_ provider:CXProvider) {
        guard activeProvider === provider else { return }
        // A reset leaves this provider unusable. Build a fresh one on demand
        // for the next invitation, never retry a report for this invitation.
        activeProvider = nil
        provider.setDelegate(nil,queue:nil)
        provider.invalidate()
        #if targetEnvironment(simulator) && DEBUG
        mark("provider-reset")
        #endif
        // A reset invalidates the system presentation. Only a still-unanswered
        // report can recover. Never revive an answered, ended or refused call.
        if call?.phase == .ringing, let interrupted = pendingReset {
            interrupted()
        } else {
            finish(.failed,report:false)
        }
    }
    func provider(_ provider:CXProvider,perform action:CXAnswerCallAction) {
        guard activeProvider === provider else { action.fail();return }
        guard call?.id == action.callUUID, call?.transition(.checking,at:now) == true, let state = call else {
            action.fail();return
        }
        answering = action
        signal("validate",state)
    }
    func provider(_ provider:CXProvider,perform action:CXEndCallAction) {
        guard activeProvider === provider else { action.fail();return }
        #if targetEnvironment(simulator) && DEBUG
        mark("system-end")
        #endif
        guard let state = call, state.id == action.callUUID else { action.fail();return }
        clear()
        signal("end",state)
        action.fulfill()
    }
    func provider(_ provider:CXProvider,perform action:CXSetMutedCallAction) {
        guard activeProvider === provider else { action.fail();return }
        guard let state = call, state.id == action.callUUID, state.phase == .connected, muting == nil else {
            action.fail();return
        }
        muting = action
        signal(action.isMuted ? "mute" : "unmute",state)
    }
    func provider(_ provider:CXProvider,timedOutPerforming action:CXAction) {
        guard activeProvider === provider else { return }
        guard (action as? CXCallAction)?.callUUID == call?.id else { return }
        if answering?.uuid == action.uuid { answering = nil }
        if muting?.uuid == action.uuid { muting = nil }
        finish(.failed)
    }
    func provider(_ provider:CXProvider,didActivate audioSession:AVAudioSession) {
        guard activeProvider === provider else { return }
        audioReady = true
        beginIfReady()
    }
    func provider(_ provider:CXProvider,didDeactivate audioSession:AVAudioSession) {
        guard activeProvider === provider else { return }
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
        var registered = StudyApplePlugin.registration["owner"]
        #if targetEnvironment(simulator) && DEBUG
        if ["studygram","dropped"].contains(scenario), ["next","recover"].contains(op) { registered = testOwner }
        #endif
        guard !owner.isEmpty, owner == registered else { result(false);return }
        switch op {
        case "token":
            request.resolve(["ok":enabled,"token":token ?? "","known":token != nil]);return
        case "next":
            guard let first = commands.first, first["owner"] == owner else { result(false);return }
            if first["action"] == "recover" && UIApplication.shared.applicationState != .active {
                result(false);return
            }
            if StudyLock.shared.isLocked && ["validate","join","unmute","recover"].contains(first["action"] ?? "") {
                result(false);return
            }
            request.resolve(commands.removeFirst());return
        case "recover":
            guard let state = recovery, UIApplication.shared.applicationState == .active,
                  state.canRecover(owner:owner,event:event,locked:StudyLock.shared.isLocked,
                                   busy:occupied || call != nil,now:now) else { result(false);return }
            #if targetEnvironment(simulator) && DEBUG
            mark("fallback")
            #endif
            result(true)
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
