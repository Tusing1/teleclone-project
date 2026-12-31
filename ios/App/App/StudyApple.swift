import UIKit
import Capacitor
import UserNotifications

@objc(StudyApplePlugin)
public final class StudyApplePlugin: CAPPlugin, CAPBridgedPlugin, NotificationHandlerProtocol {
    public let identifier = "StudyApplePlugin"
    public let jsName = "StudyApple"
    public let pluginMethods: [CAPPluginMethod] = [
        "status","enroll","activate","disable","settings","consume","dismiss","system"
    ].map { CAPPluginMethod(name:$0,returnType:CAPPluginReturnPromise) }

    static weak var current: StudyApplePlugin?
    private static let key = "studygram.apple.registration"
    static var registration: [String:String] {
        UserDefaults.standard.dictionary(forKey:key) as? [String:String] ?? [:]
    }
    private var environment: String {
        let mode = Bundle.main.object(forInfoDictionaryKey:"StudyGramAPNs") as? String ?? ""
        return ["sandbox","production"].contains(mode) ? mode : ""
    }
    private var waiting: CAPPluginCall?
    private var previousToken: Data?
    private var pending: StudyNotice?
    private var timer: DispatchWorkItem?
    private let center = UNUserNotificationCenter.current()

    public override func load() {
        super.load()
        Self.current = self
        bridge?.notificationRouter.pushNotificationHandler = self
        bridge?.notificationRouter.localNotificationHandler = self
        let view = UNNotificationAction(identifier:"SG_VIEW",title:"View call",options:[.foreground,.authenticationRequired])
        center.setNotificationCategories([UNNotificationCategory(identifier:"SG_CALL",actions:[view],intentIdentifiers:[],options:[])])
    }
    @objc func system(_ call:CAPPluginCall) {
        DispatchQueue.main.async { StudyCalls.shared.handle(call) }
    }
    @objc func status(_ call: CAPPluginCall) {
        center.getNotificationSettings { settings in
            DispatchQueue.main.async {
                let record = Self.registration
                let allowed = settings.authorizationStatus == .authorized || settings.authorizationStatus == .provisional
                call.resolve(["configured":!self.environment.isEmpty, "allowed":allowed,
                              "owner":record["owner"] ?? "", "binding":record["binding"] ?? "",
                              "installation":self.installation()])
            }
        }
    }
    // This private installation ID never travels in notifications.
    private func installation() -> String {
        let key = "studygram.apple.installation"
        if let id = UserDefaults.standard.string(forKey:key), UUID(uuidString:id) != nil { return id }
        let value = UUID().uuidString.lowercased()
        UserDefaults.standard.set(value,forKey:key)
        return value
    }
    @objc func enroll(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard !self.environment.isEmpty, self.waiting == nil else { call.reject("Apple alerts are unavailable."); return }
            self.waiting = call
            let start = {
                guard self.waiting === call else { return }
                let timeout = DispatchWorkItem { [weak self] in self?.registered(nil) }
                self.timer = timeout
                DispatchQueue.main.asyncAfter(deadline:.now()+15,execute:timeout)
                UIApplication.shared.registerForRemoteNotifications()
            }
            if call.getBool("prompt") == true {
                self.center.requestAuthorization(options:[.alert,.sound]) { allowed,_ in
                    DispatchQueue.main.async {
                        guard self.waiting === call else { return }
                        if allowed { start() }
                        else { self.waiting = nil; call.reject("Allow notifications in Apple Settings.") }
                    }
                }
            } else { start() }
        }
    }
    func registered(_ token: Data?) {
        timer?.cancel()
        timer = nil
        guard let call = waiting else {
            if let token = token, previousToken != token, Self.registration["owner"] != nil {
                previousToken = token
                notifyListeners("renew",data:[:])
            }
            return
        }
        waiting = nil
        guard let token = token, !token.isEmpty else { call.reject("Apple could not register this device. Try again when connected."); return }
        previousToken = token
        call.resolve(["environment":environment,"token":token.map { String(format:"%02x",$0) }.joined()])
    }
    @objc func activate(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let owner = call.getString("owner"), let binding = call.getString("binding"),
                  UUID(uuidString:owner) != nil, UUID(uuidString:binding) != nil, self.previousToken != nil
            else { call.reject("Registration incomplete."); return }
            UserDefaults.standard.set(["owner":owner,"binding":binding],forKey:Self.key)
            StudyCalls.shared.start()
            call.resolve()
        }
    }
    @objc func disable(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let binding = Self.registration["binding"]
            StudyCalls.shared.stop()
            self.pending = nil
            self.previousToken = nil
            UserDefaults.standard.removeObject(forKey:Self.key)
            UIApplication.shared.unregisterForRemoteNotifications()
            if let binding = binding { Self.remove(binding:binding) { } }
            call.resolve()
        }
    }
    @objc func settings(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let url = URL(string:UIApplication.openSettingsURLString) else { call.reject("Settings unavailable."); return }
            UIApplication.shared.open(url,options:[:]) { ok in
                if ok { call.resolve() } else { call.reject("Settings unavailable.") }
            }
        }
    }

    public func willPresent(notification: UNNotification) -> UNNotificationPresentationOptions {
        if notification.request.identifier.hasPrefix("study.") { return [.banner,.sound] }
        guard let notice = StudyNotice(notification.request.content.userInfo,binding:Self.registration["binding"] ?? ""),
              notice.kind == "message", notice.expires > Date().timeIntervalSince1970 else { return [] }
        // The existing realtime listener rings and shows the call when the app is open.
        return [.banner,.sound]
    }
    public func didReceive(response: UNNotificationResponse) {
        guard [UNNotificationDefaultActionIdentifier,"SG_VIEW"].contains(response.actionIdentifier),
              let notice = StudyNotice(response.notification.request.content.userInfo,binding:Self.registration["binding"] ?? ""),
              notice.kind != "ended" else { return }
        DispatchQueue.main.async {
            self.pending = notice
            self.notifyListeners("open",data:[:])
        }
    }
    @objc func consume(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            let record = Self.registration
            guard !StudyLock.shared.isLocked, let notice = self.pending,
                  notice.binding == record["binding"], record["owner"] == call.getString("owner"),
                  let route = notice.route(at:Date().timeIntervalSince1970) else { call.resolve(); return }
            self.pending = nil
            call.resolve(route)
        }
    }
    @objc func dismiss(_ call: CAPPluginCall) {
        let record = Self.registration
        guard let binding = record["binding"], record["owner"] == call.getString("owner"),
              let event = call.getString("event"), UUID(uuidString:event) != nil else { call.resolve(); return }
        if call.getBool("callEnded") == true {
            DispatchQueue.main.async { StudyCalls.shared.remoteEnd(event) }
        }
        Self.remove(binding:binding,event:event) { call.resolve() }
    }
    static func ended(_ data: [AnyHashable:Any], completion: @escaping (UIBackgroundFetchResult)->Void) {
        guard let notice = StudyNotice(data,binding:registration["binding"] ?? ""), notice.kind == "ended"
        else { completion(.noData); return }
        StudyCalls.shared.remoteEnd(notice.event)
        if current?.pending?.event == notice.event { current?.pending = nil }
        remove(binding:notice.binding,event:notice.event) { completion(.newData) }
    }
    private static func remove(binding: String, event: String? = nil, done: @escaping ()->Void) {
        let center = UNUserNotificationCenter.current()
        center.getDeliveredNotifications { items in
            let ids = items.compactMap { item -> String? in
                guard let notice = StudyNotice(item.request.content.userInfo,binding:binding),
                      event == nil || notice.event == event else { return nil }
                return item.request.identifier
            }
            if !ids.isEmpty { center.removeDeliveredNotifications(withIdentifiers:ids) }
            done()
        }
    }
}
