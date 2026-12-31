import UIKit
import Capacitor
import AVFoundation
import MediaPlayer
import UserNotifications
import Network
import CryptoKit
import Security

@objc(StudyDevicePlugin)
public final class StudyDevicePlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "StudyDevicePlugin"
    public let jsName = "StudyDevice"
    public let pluginMethods: [CAPPluginMethod] = [
        "appLock","audio","output","playback","shareLink","openMeet","reminder","cancelReminders",
        "protectChatKey","onWifi"
    ].map { CAPPluginMethod(name:$0,returnType:CAPPluginReturnPromise) }
    private var calling = false
    private var listening = false
    private var playing = false
    private var route = "auto"
    private let session = AVAudioSession.sharedInstance()
    private var commands = [(MPRemoteCommand,Any)]()
    private let pathMonitor = NWPathMonitor()
    private let vaultQueue = DispatchQueue(label:"app.studygram.keychain")

    public override func load() {
        super.load()
        pathMonitor.start(queue:DispatchQueue(label:"app.studygram.connectivity"))
    }
    deinit { pathMonitor.cancel() }

    @objc func onWifi(_ call:CAPPluginCall) {
        let path = pathMonitor.currentPath
        call.resolve(["allowed":path.status == .satisfied && path.usesInterfaceType(.wifi)
                      && !path.isExpensive && !path.isConstrained && !path.usesInterfaceType(.cellular)])
    }

    private enum VaultError: Error { case unavailable }
    private func wrappingKey(create:Bool) throws -> SymmetricKey {
        let item:[String:Any] = [
            kSecClass as String:kSecClassGenericPassword,
            kSecAttrService as String:"com.studygram.app.device",
            kSecAttrAccount as String:"chat-wrap-v1"
        ]
        var query = item
        query[kSecReturnData as String] = true
        var found:CFTypeRef?
        let status = SecItemCopyMatching(query as CFDictionary,&found)
        if status == errSecSuccess, let data = found as? Data, data.count == 32 {
            return SymmetricKey(data:data)
        }
        // An unreadable or missing key must never be replaced during a read.
        guard create, status == errSecItemNotFound else { throw VaultError.unavailable }
        let key = SymmetricKey(size:.bits256)
        var record = item
        record[kSecValueData as String] = key.withUnsafeBytes { Data($0) }
        record[kSecAttrAccessible as String] = kSecAttrAccessibleWhenUnlockedThisDeviceOnly
        let result = SecItemAdd(record as CFDictionary,nil)
        guard result == errSecSuccess || result == errSecDuplicateItem else { throw VaultError.unavailable }
        return try wrappingKey(create:false)
    }

    @objc func protectChatKey(_ call:CAPPluginCall) {
        guard let scope = call.getString("scope"), let opening = call.getBool("opening"),
              let input = call.getString("input"), !input.isEmpty, input.utf8.count <= 2097152,
              scope.hasPrefix("current:") || scope.hasPrefix("history:"),
              UUID(uuidString:String(scope.dropFirst(8))) != nil else {
            call.reject("Invalid chat key request."); return
        }
        vaultQueue.async {
            do {
                let key = try self.wrappingKey(create:!opening)
                let context = Data(scope.utf8)
                if opening {
                    guard let data = Data(base64Encoded:input) else { throw VaultError.unavailable }
                    let box = try AES.GCM.SealedBox(combined:data)
                    let bytes = try AES.GCM.open(box,using:key,authenticating:context)
                    guard let output = String(data:bytes,encoding:.utf8) else { throw VaultError.unavailable }
                    call.resolve(["output":output])
                } else {
                    let box = try AES.GCM.seal(Data(input.utf8),using:key,authenticating:context)
                    guard let data = box.combined else { throw VaultError.unavailable }
                    call.resolve(["output":data.base64EncodedString()])
                }
            } catch { call.reject("Unlock your device and try opening private chats again.") }
        }
    }

    @objc func appLock(_ call:CAPPluginCall) {
        DispatchQueue.main.async {
            let lock = StudyLock.shared
            func status() { call.resolve(["enabled":lock.enabled,"available":lock.available]) }
            guard let target = call.getBool("enabled") else { status(); return }
            lock.change(target) { success in
                if success { status() } else { call.reject("Authentication required.") }
            }
        }
    }

    @objc func shareLink(_ call:CAPPluginCall) {
        guard let raw = call.getString("url"), raw.count <= 200,
              raw.range(of:#"^https://studdybuddyapp\.com/(?:[pq]#[\w-]{22}|i#[\w-]{11}|invite/[\w-]{4,128})$"#,options:.regularExpression) != nil,
              let link = URL(string:raw) else { call.reject("Invalid link."); return }
        DispatchQueue.main.async {
            if call.getBool("copy") == true {
                UIPasteboard.general.setItems([["public.utf8-plain-text":raw]],options:[.localOnly:true])
                call.resolve(); return
            }
            guard let host = self.bridge?.viewController, host.presentedViewController == nil,
                  host.view.window != nil else { call.reject("Close the other sheet first."); return }
            let share = UIActivityViewController(activityItems:[link],applicationActivities:nil)
            if let popover = share.popoverPresentationController {
                popover.sourceView = host.view
                popover.sourceRect = CGRect(x:host.view.bounds.midX,y:host.view.bounds.midY,width:1,height:1)
                popover.permittedArrowDirections = []
            }
            share.completionWithItemsHandler = { _,_,_,error in
                if error == nil { call.resolve() } else { call.reject("Unable to share.") }
            }
            host.present(share,animated:true)
        }
    }
    @objc func openMeet(_ call:CAPPluginCall) {
        guard let code = call.getString("code"),
              code.range(of:"^[a-z]{3}-[a-z]{4}-[a-z]{3}$",options:.regularExpression) != nil,
              let url = URL(string:"https://meet.google.com/"+code) else { call.reject("Invalid meeting."); return }
        DispatchQueue.main.async {
            UIApplication.shared.open(url,options:[:]) { ok in
                if ok { call.resolve() } else { call.reject("Unable to open Meet.") }
            }
        }
    }

    // WebRTC owns the stream. Routing must never restart a connection or reacquire the mic.
    private func applyRoute() throws {
        if calling && !listening {
            let options: AVAudioSession.CategoryOptions = [.allowBluetoothHFP]
            if session.category != .playAndRecord || session.mode != .voiceChat {
                try session.setCategory(.playAndRecord,mode:.voiceChat,options:options)
            }
            if !StudyCalls.shared.ownsSession { try session.setActive(true) }
            let connected = session.currentRoute.outputs.contains { ![.builtInReceiver,.builtInSpeaker].contains($0.portType) }
            let loud = route == "Speaker" || (route == "room" && !connected)
            try session.overrideOutputAudioPort(loud ? .speaker : .none)
        } else if calling || playing {
            try session.setCategory(.playback,mode:.default)
            try session.setActive(true)
        } else {
            if !StudyCalls.shared.ownsSession { try? session.setActive(false,options:.notifyOthersOnDeactivation) }
        }
    }
    private func outputs() -> [String:Any] {
        let port = session.currentRoute.outputs.first?.portType
        let regular = UIDevice.current.userInterfaceIdiom == .phone ? "Phone" : "System"
        let other = port != nil && port != .builtInReceiver && port != .builtInSpeaker
        let normal = other ? "Headset" : regular
        return ["route":port == .builtInSpeaker ? "Speaker" : normal,
                "options":listening || (regular == "System" && !other) ? [normal] : [normal,"Speaker"]]
    }
    @objc func audio(_ call:CAPPluginCall) {
        DispatchQueue.main.async {
            self.calling = call.getBool("active") == true
            StudyCalls.shared.occupied = self.calling
            self.listening = self.calling && call.getBool("listen") == true
            if !self.calling { self.route = "auto" }
            do { try self.applyRoute(); call.resolve() }
            catch { call.reject("Could not configure call audio.") }
        }
    }
    @objc func output(_ call:CAPPluginCall) {
        DispatchQueue.main.async {
            let chosen = call.getString("route") ?? "auto"
            self.route = chosen == "reset" ? "auto" : chosen
            do {
                if self.calling && chosen != "reset" { try self.applyRoute() }
                call.resolve(self.outputs())
            } catch { call.reject("Could not switch audio.") }
        }
    }
    private func installControls() {
        guard commands.isEmpty else { return }
        let center = MPRemoteCommandCenter.shared()
        func bind(_ command: MPRemoteCommand,_ action:String) {
            command.isEnabled = true
            let handle = command.addTarget { [weak self] event in
                let seconds = (event as? MPChangePlaybackPositionCommandEvent)?.positionTime ?? 0
                DispatchQueue.main.async {
                    guard let self = self, !self.calling else { return }
                    self.notifyListeners("player",data:["action":action,"position":seconds*1000])
                }
                return .success
            }
            commands.append((command,handle))
        }
        center.skipForwardCommand.preferredIntervals = [15]
        center.skipBackwardCommand.preferredIntervals = [15]
        bind(center.playCommand,"play"); bind(center.pauseCommand,"pause")
        bind(center.skipBackwardCommand,"back"); bind(center.skipForwardCommand,"forward")
        bind(center.changePlaybackPositionCommand,"seek")
    }
    @objc func playback(_ call:CAPPluginCall) {
        DispatchQueue.main.async {
            let info = MPNowPlayingInfoCenter.default()
            let stop = call.getBool("stop") == true
            let active = !stop && call.getBool("playing") == true && !self.calling
            if active != self.playing {
                self.playing = active
                if !self.calling {
                    do { try self.applyRoute() }
                    catch { self.playing = false; call.reject("Audio unavailable."); return }
                }
            }
            if stop || self.calling {
                for (command,handle) in self.commands { command.removeTarget(handle) }
                self.commands.removeAll()
                info.nowPlayingInfo = nil
            } else {
                self.installControls()
                var values:[String:Any] = [
                    MPMediaItemPropertyTitle:"StudyGram audio",
                    MPNowPlayingInfoPropertyElapsedPlaybackTime:(call.getDouble("position") ?? 0)/1000,
                    MPNowPlayingInfoPropertyPlaybackRate:active ? (call.getDouble("speed") ?? 1) : 0
                ]
                if let length = call.getDouble("duration"),length > 0 { values[MPMediaItemPropertyPlaybackDuration] = length/1000 }
                info.nowPlayingInfo = values
            }
            call.resolve()
        }
    }

    // Schedule only local reminders. No account name or note body on the lock screen.
    private var cancelled = [String:Int]()
    @objc func reminder(_ call:CAPPluginCall) {
        guard let owner = UUID(uuidString:call.getString("owner") ?? ""),
              let job = UUID(uuidString:call.getString("id") ?? ""),
              let time = call.getDouble("time"),time.isFinite else { call.reject("Invalid reminder.");return }
        let prefix = "study."+owner.uuidString+"."
        let id = prefix+job.uuidString
        let center = UNUserNotificationCenter.current()
        DispatchQueue.main.async {
            if time == 0 {
                self.cancelled[id,default:0] += 1
                center.removePendingNotificationRequests(withIdentifiers:[id])
                center.removeDeliveredNotifications(withIdentifiers:[id])
                call.resolve();return
            }
            let epoch = self.cancelled[prefix,default:0], revision = self.cancelled[id,default:0]
            center.requestAuthorization(options:[.alert,.sound]) { granted,_ in
                DispatchQueue.main.async {
                    let delay = time/1000-Date().timeIntervalSince1970
                    guard granted, delay > 0, self.cancelled[prefix,default:0] == epoch,
                          self.cancelled[id,default:0] == revision else {call.reject("Reminder unavailable.");return}
                    let content = UNMutableNotificationContent()
                    content.title = "StudyGram"
                    content.body = "You have a study reminder."
                    content.sound = .default
                    let trigger = UNTimeIntervalNotificationTrigger(timeInterval:max(1,delay),repeats:false)
                    center.add(UNNotificationRequest(identifier:id,content:content,trigger:trigger)) { err in
                        if err == nil { call.resolve() } else { call.reject("Unable to schedule reminder.") }
                    }
                }
            }
        }
    }
    @objc func cancelReminders(_ call:CAPPluginCall) {
        guard let owner = UUID(uuidString:call.getString("owner") ?? "") else { call.reject("Invalid account.");return }
        let prefix = "study."+owner.uuidString+"."
        DispatchQueue.main.async {
            self.cancelled[prefix,default:0] += 1
            let center = UNUserNotificationCenter.current()
            center.getPendingNotificationRequests { items in
                center.removePendingNotificationRequests(withIdentifiers:items.map(\.identifier).filter{$0.hasPrefix(prefix)})
                center.getDeliveredNotifications { items in
                    center.removeDeliveredNotifications(withIdentifiers:items.map{$0.request.identifier}.filter{$0.hasPrefix(prefix)})
                    call.resolve()
                }
            }
        }
    }
}
