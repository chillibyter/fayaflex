import UIKit
import Capacitor
import AppTrackingTransparency
import FBSDKCoreKit

// Custom view controller that registers HealthKit plugin
class FayaFlexViewController: CAPBridgeViewController {
    override open func capacitorDidLoad() {
        // Register plugin BEFORE calling super (which triggers JS init)
        bridge?.registerPluginInstance(HealthKitPlugin())
        bridge?.registerPluginInstance(MetaMeasurementPlugin())
        print("HealthKitPlugin: Registered in capacitorDidLoad")
        super.capacitorDidLoad()
    }
}

@UIApplicationMain
class AppDelegate: UIResponder, UIApplicationDelegate {
    var window: UIWindow?

    func application(_ application: UIApplication, didFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]?) -> Bool {
        let viewController = FayaFlexViewController()
        
        window = UIWindow(frame: UIScreen.main.bounds)
        window?.rootViewController = viewController
        window?.makeKeyAndVisible()
        
        return true
    }

    func applicationWillResignActive(_ application: UIApplication) {
    }

    func applicationDidEnterBackground(_ application: UIApplication) {
    }

    func applicationWillEnterForeground(_ application: UIApplication) {
    }

    func applicationDidBecomeActive(_ application: UIApplication) {
    }

    func applicationWillTerminate(_ application: UIApplication) {
    }

    func application(_ app: UIApplication, open url: URL, options: [UIApplication.OpenURLOptionsKey: Any] = [:]) -> Bool {
        return ApplicationDelegateProxy.shared.application(app, open: url, options: options)
    }

    func application(_ application: UIApplication, continue userActivity: NSUserActivity, restorationHandler: @escaping ([UIUserActivityRestoring]?) -> Void) -> Bool {
        return ApplicationDelegateProxy.shared.application(application, continue: userActivity, restorationHandler: restorationHandler)
    }

    func application(_ application: UIApplication, didRegisterForRemoteNotificationsWithDeviceToken deviceToken: Data) {
        NotificationCenter.default.post(name: .capacitorDidRegisterForRemoteNotifications, object: deviceToken)
    }

    func application(_ application: UIApplication, didFailToRegisterForRemoteNotificationsWithError error: Error) {
        NotificationCenter.default.post(name: .capacitorDidFailToRegisterForRemoteNotifications, object: error)
    }
}

// Kept in the existing target source: the local Xcode project isn't versioned.
@objc(MetaMeasurementPlugin)
public final class MetaMeasurementPlugin: CAPPlugin, CAPBridgedPlugin {
    public let identifier = "MetaMeasurementPlugin"
    public let jsName = "MetaMeasurement"
    public let pluginMethods: [CAPPluginMethod] = ["start", "status", "change", "record"].map {
        CAPPluginMethod(name: $0, returnType: CAPPluginReturnPromise)
    }
    private let offKey = "fx.meta.disabled"
    private var started = false
    private var active = false
    private var initialized = false
    private var requested = false
    private var token: String? {
        guard let value = Bundle.main.object(forInfoDictionaryKey: "FacebookClientToken") as? String,
              value.range(of: "^[a-zA-Z0-9_-]{16,128}$", options: .regularExpression) != nil else { return nil }
        return value
    }
    private var enabled: Bool {
        token != nil && !UserDefaults.standard.bool(forKey: offKey) &&
            ATTrackingManager.trackingAuthorizationStatus == .authorized
    }
    private func report(_ call: CAPPluginCall) {
        call.resolve(["configured": token != nil, "enabled": enabled,
                      "blocked": [.restricted, .denied].contains(ATTrackingManager.trackingAuthorizationStatus)])
    }
    @objc public func status(_ call: CAPPluginCall) {
        DispatchQueue.main.async { self.report(call) }
    }
    @objc public func start(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.token != nil, !self.started else { self.report(call); return }
            self.started = true
            NotificationCenter.default.addObserver(self, selector: #selector(self.foreground), name: UIApplication.didBecomeActiveNotification, object: nil)
            NotificationCenter.default.addObserver(self, selector: #selector(self.background), name: UIApplication.didEnterBackgroundNotification, object: nil)
            self.foreground()
            self.report(call)
        }
    }
    @objc private func background() { active = false }
    @objc private func foreground() {
        guard started, UIApplication.shared.applicationState == .active,
              !UserDefaults.standard.bool(forKey: offKey), token != nil else { return }
        if ATTrackingManager.trackingAuthorizationStatus == .notDetermined && !requested {
            requested = true
            ATTrackingManager.requestTrackingAuthorization { _ in
                DispatchQueue.main.async { self.foreground() }
            }
            return
        }
        guard enabled, !active else { return }
        active = true
        if !initialized {
            _ = FBSDKCoreKit.ApplicationDelegate.shared.application(UIApplication.shared, didFinishLaunchingWithOptions: nil)
            initialized = true
        }
        let settings = FBSDKCoreKit.Settings.shared
        settings.isAutoLogAppEventsEnabled = false
        settings.isAdvertiserIDCollectionEnabled = false
        if #unavailable(iOS 17.0) { settings.isAdvertiserTrackingEnabled = true }
        if !settings.isAutoLogAppEventsEnabled { AppEvents.shared.activateApp() }
    }
    @objc public func change(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard let allow = call.getBool("enabled") else { call.reject("Missing choice"); return }
            UserDefaults.standard.set(!allow, forKey: self.offKey)
            if allow {
                self.requested = false
                self.foreground()
            } else {
                self.active = false
                if self.initialized {
                    if #unavailable(iOS 17.0) { FBSDKCoreKit.Settings.shared.isAdvertiserTrackingEnabled = false }
                }
            }
            self.report(call)
        }
    }
    @objc public func record(_ call: CAPPluginCall) {
        DispatchQueue.main.async {
            guard self.enabled, self.active else { call.resolve(); return }
            switch call.getString("event") {
            case "registration": AppEvents.shared.logEvent(.completedRegistration)
            case "tutorial": AppEvents.shared.logEvent(.completedTutorial)
            default: call.reject("Unsupported event"); return
            }
            call.resolve()
        }
    }
}
