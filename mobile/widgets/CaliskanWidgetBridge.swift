import Foundation
import WidgetKit
import React

@objc(CaliskanWidgetBridge)
final class CaliskanWidgetBridge: NSObject {
    private let group = "group.com.caliskangroup.rma.widgets"
    private let key = "orderSummaryV1"
    @objc static func requiresMainQueueSetup() -> Bool { false }
    @objc(setSummary:resolver:rejecter:)
    func setSummary(_ json: String, resolver resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard json.utf8.count <= 1024, let data = json.data(using: .utf8),
              let obj = try? JSONSerialization.jsonObject(with: data) as? [String: Any],
              Set(obj.keys) == Set(["preparing","shipped","delivered","updatedAt"]),
              ["preparing","shipped","delivered"].allSatisfy({ (obj[$0] as? Int).map { $0 >= 0 && $0 <= 1000000 } ?? false }),
              let updated = obj["updatedAt"] as? Double, updated.isFinite,
              FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil,
              let defaults = UserDefaults(suiteName: group) else {
            reject("WIDGET_DATA", "Araç takımı verisi kaydedilemedi.", nil); return
        }
        defaults.set(json, forKey: key)
        WidgetCenter.shared.reloadTimelines(ofKind: "caliskan.orders")
        resolve(true)
    }
    @objc(clearSummary:rejecter:)
    func clearSummary(_ resolve: @escaping RCTPromiseResolveBlock, rejecter reject: @escaping RCTPromiseRejectBlock) {
        guard FileManager.default.containerURL(forSecurityApplicationGroupIdentifier: group) != nil,
              let defaults = UserDefaults(suiteName: group) else { reject("WIDGET_GROUP","Araç takımı erişimi yok.",nil); return }
        defaults.removeObject(forKey: key)
        WidgetCenter.shared.reloadTimelines(ofKind: "caliskan.orders")
        resolve(true)
    }
}
