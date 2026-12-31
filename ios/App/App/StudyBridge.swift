import UIKit
import Capacitor
import LocalAuthentication
import WebKit

final class StudyBridge: CAPBridgeViewController {
    override func capacitorDidLoad() {
        super.capacitorDidLoad()
        bridge?.registerPluginInstance(StudyDevicePlugin())
        bridge?.registerPluginInstance(StudyApplePlugin())
        bridge?.registerPluginInstance(StudyFilesPlugin())
        #if targetEnvironment(simulator) && DEBUG
        if let scene = UserDefaults.standard.string(forKey:"StudyGramScene"),
           ["inbox","connect","settings","channel"].contains(scene),
           let url = Bundle.main.url(forResource:"simulator-fixture",withExtension:"js"),
           let fixture = try? String(contentsOf:url,encoding:.utf8),
           let content = webView?.configuration.userContentController {
            content.add(SimulatorReady(scene),name:"studyGramReady")
            let script = "window.studyGramScene='\(scene)';" + fixture
            content.addUserScript(WKUserScript(source:script,injectionTime:.atDocumentStart,forMainFrameOnly:true))
        }
        #endif
    }
}

#if targetEnvironment(simulator) && DEBUG
private final class SimulatorReady:NSObject, WKScriptMessageHandler {
    private let scene:String
    init(_ value:String) { scene = value; super.init() }
    func userContentController(_ userContentController:WKUserContentController,didReceive message:WKScriptMessage) {
        guard message.frameInfo.isMainFrame else { return }
        if let mode = ProcessInfo.processInfo.environment["STUDYGRAM_TEST_INCOMING"],
           ["studygram","dropped"].contains(mode), message.body as? String == "fallback" {
            let file = FileManager.default.temporaryDirectory.appendingPathComponent("probe-\(mode)-visible")
            try? Data("1".utf8).write(to:file,options:.atomic)
            return
        }
        guard message.body as? String == scene else { return }
        let marker = FileManager.default.temporaryDirectory.appendingPathComponent("ready-"+scene)
        try? Data(scene.utf8).write(to:marker,options:.atomic)
        if scene == "inbox" { StudyCalls.shared.checkLocalInvitation() }
    }
}
#endif

// A native cover shields the app switcher without suspending an ongoing class.
final class StudyLock: NSObject {
    static let shared = StudyLock()
    private let key = "studygram.deviceLock"
    var enabled: Bool { UserDefaults.standard.bool(forKey:key) }
    var available: Bool { LAContext().canEvaluatePolicy(.deviceOwnerAuthentication, error:nil) }
    private var prompt: LAContext?
    private let cover = UIView()
    private var locked = false
    var isLocked: Bool { enabled && locked }
    private var generation = 0

    private override init() {
        super.init()
        cover.backgroundColor = UIColor(red:0.09,green:0.07,blue:0.14,alpha:1)
        cover.accessibilityViewIsModal = true
        let button = UIButton(type:.system)
        button.setTitle("Unlock StudyGram",for:.normal)
        button.setTitleColor(.white, for:.normal)
        button.titleLabel?.font = .preferredFont(forTextStyle:.headline)
        button.backgroundColor = UIColor(red:0.34,green:0.22,blue:0.73,alpha:1)
        button.layer.cornerRadius = 18
        button.addTarget(self,action:#selector(unlock),for:.touchUpInside)
        cover.addSubview(button)
        button.translatesAutoresizingMaskIntoConstraints = false
        NSLayoutConstraint.activate([
            button.centerXAnchor.constraint(equalTo:cover.centerXAnchor),
            button.centerYAnchor.constraint(equalTo:cover.centerYAnchor),
            button.widthAnchor.constraint(equalToConstant:232),
            button.heightAnchor.constraint(equalToConstant:56)
        ])
    }
    func protect(_ window:UIWindow?, background:Bool) {
        guard enabled else { return }
        if background {
            generation += 1
            prompt?.invalidate()
            prompt = nil
            locked = true
        }
        guard let window = window else { return }
        cover.frame = window.bounds
        cover.autoresizingMask = [.flexibleWidth,.flexibleHeight]
        window.addSubview(cover)
    }
    func resume(_ window:UIWindow?) {
        if enabled && locked {
            protect(window,background:false)
            unlock()
        } else { cover.removeFromSuperview() }
    }
    private func authenticate(_ reason:String, result:@escaping (Bool)->Void) {
        guard prompt == nil, available, UIApplication.shared.applicationState == .active else {
            result(false); return
        }
        let current = LAContext()
        let start = generation
        prompt = current
        current.evaluatePolicy(.deviceOwnerAuthentication,localizedReason:reason) { success,_ in
            DispatchQueue.main.async {
                if self.prompt === current { self.prompt = nil }
                result(success && start == self.generation)
            }
        }
    }
    @objc private func unlock() {
        guard locked, prompt == nil else { return }
        authenticate("Unlock your StudyGram chats") { success in
            guard success else { return }
            self.locked = false
            StudyApplePlugin.current?.notifyListeners("open",data:[:])
            StudyApplePlugin.current?.notifyListeners("systemCall",data:[:])
            self.cover.removeFromSuperview()
        }
    }
    func change(_ target:Bool, completion:@escaping (Bool)->Void) {
        guard !locked else { completion(false); return }
        authenticate("Change StudyGram app lock") { success in
            if success { UserDefaults.standard.set(target,forKey:self.key) }
            completion(success)
        }
    }
}
