import Foundation
import SwiftUI
import WidgetKit

// Expo's app-side widget writer stores these property-list entries in the shared
// App Group. Render them with SwiftUI directly, without the Expo JS renderer.
private let businessPendingKind = "PendingApplicationsWidget"

struct BusinessPendingEntry: TimelineEntry {
  let date: Date
  let count: Int?
  let scheme: String
}

struct BusinessPendingTimelineProvider: TimelineProvider {
  private var appGroup: String? {
    Bundle.main.object(forInfoDictionaryKey: "ExpoWidgetsAppGroupIdentifier") as? String
  }

  private var defaultScheme: String {
    appGroup?.hasSuffix(".dev") == true ? "caliskanbusiness-dev" : "caliskanbusiness"
  }

  private func missing(at date: Date) -> BusinessPendingEntry {
    BusinessPendingEntry(date: date, count: nil, scheme: defaultScheme)
  }

  private func readEntries() -> [BusinessPendingEntry] {
    guard let group = appGroup, let defaults = UserDefaults(suiteName: group),
      let raw = defaults.array(forKey: "__expo_widgets_PendingApplicationsWidget_timeline") as? [[String: Any]]
    else { return [] }

    return raw.compactMap { item -> BusinessPendingEntry? in
      guard let timestamp = item["timestamp"] as? NSNumber,
        let props = item["props"] as? [String: Any]
      else { return nil }
      let time = timestamp.doubleValue / 1000
      guard time.isFinite else { return nil }
      let number = props["count"] as? NSNumber
      let value = number?.intValue
      let count: Int? = value.flatMap { $0 >= 0 ? $0 : nil }
      let scheme = props["scheme"] as? String == "caliskanbusiness-dev" ? "caliskanbusiness-dev" : "caliskanbusiness"
      return BusinessPendingEntry(date: Date(timeIntervalSince1970: time), count: count, scheme: scheme)
    }.sorted { $0.date < $1.date }
  }

  private func current(at now: Date, entries: [BusinessPendingEntry]) -> BusinessPendingEntry {
    guard let latest = entries.last(where: { $0.date <= now }) else { return missing(at: now) }
    // Enforce the expiry even if WidgetKit reloads a previously persisted entry.
    let count = now.timeIntervalSince(latest.date) <= 6 * 60 * 60 ? latest.count : nil
    return BusinessPendingEntry(date: now, count: count, scheme: latest.scheme)
  }

  private let timelineKey = "__expo_widgets_PendingApplicationsWidget_timeline"
  private let cacheKey = "business.pending.live.cache.v1"

  private func credential() -> String? {
    guard let group = appGroup, let defaults = UserDefaults(suiteName: group),
      let first = (defaults.array(forKey: timelineKey) as? [[String: Any]])?.first,
      let props = first["props"] as? [String: Any],
      let token = props["credential"] as? String,
      token.range(of: "^[a-f0-9]{64}$", options: .regularExpression) != nil
    else { return nil }
    return token
  }

  private func cached(at now: Date, token: String) -> BusinessPendingEntry? {
    guard credential() == token, let group = appGroup,
      let cache = UserDefaults(suiteName: group)?.dictionary(forKey: cacheKey),
      cache["credential"] as? String == token,
      let count = cache["count"] as? Int, count >= 0,
      let updated = cache["updated"] as? Date, now.timeIntervalSince(updated) < 6 * 60 * 60
    else { return nil }
    return BusinessPendingEntry(date: updated, count: count, scheme: defaultScheme)
  }

  private func fallback(at now: Date, token: String, entries: [BusinessPendingEntry]) -> BusinessPendingEntry {
    if credential() != token { return missing(at: now) }
    let saved = entries.last(where: { $0.date <= now && $0.count != nil && now.timeIntervalSince($0.date) < 6 * 60 * 60 })
    let live = cached(at: now, token: token)
    let latest = [saved, live].compactMap { $0 }.max { $0.date < $1.date }
    return latest ?? missing(at: now)
  }

  private func liveEntry(token: String, completion: @escaping (BusinessPendingEntry?, Bool) -> Void) {
    guard let url = URL(string: "https://admin.ecalisgan.com/api/business-widget/live/count")
      else { completion(nil, false); return }
    var request = URLRequest(url: url, cachePolicy: .reloadIgnoringLocalCacheData, timeoutInterval: 8)
    request.setValue("Bearer " + token, forHTTPHeaderField: "Authorization")
    request.setValue("application/json", forHTTPHeaderField: "Accept")
    let config = URLSessionConfiguration.ephemeral
    config.timeoutIntervalForRequest = 8
    config.timeoutIntervalForResource = 10
    let session = URLSession(configuration: config)
    session.dataTask(with: request) { data, response, _ in
      defer { session.finishTasksAndInvalidate() }
      guard self.credential() == token else { completion(nil, true); return }
      guard let http = response as? HTTPURLResponse else { completion(nil, false); return }
      if http.statusCode == 401 || http.statusCode == 403 {
        if let group = self.appGroup { UserDefaults(suiteName: group)?.removeObject(forKey: self.cacheKey) }
        completion(nil, true); return
      }
      struct Payload: Decodable { let count: Int }
      guard http.statusCode == 200, let data,
        let value = try? JSONDecoder().decode(Payload.self, from: data), value.count >= 0
      else { completion(nil, false); return }
      let now = Date()
      if let group = self.appGroup, self.credential() == token {
        UserDefaults(suiteName: group)?.set(["credential": token, "count": value.count, "updated": now], forKey: self.cacheKey)
      }
      completion(BusinessPendingEntry(date: now, count: value.count, scheme: self.defaultScheme), false)
    }.resume()
  }

  func placeholder(in context: Context) -> BusinessPendingEntry { missing(at: Date()) }

  func getSnapshot(in context: Context, completion: @escaping (BusinessPendingEntry) -> Void) {
    let now = Date()
    let entries = readEntries()
    if let token = credential() { completion(fallback(at: now, token: token, entries: entries)) }
    else { completion(current(at: now, entries: entries)) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<BusinessPendingEntry>) -> Void) {
    let now = Date()
    let entries = readEntries()
    guard let token = credential() else {
      let active = current(at: now, entries: entries)
      completion(Timeline(entries: [active] + entries.filter { $0.date > now }, policy: .after(now.addingTimeInterval(15 * 60))))
      return
    }
    liveEntry(token: token) { live, unauthorized in
      let now = Date()
      let active = unauthorized || self.credential() != token ? self.missing(at: now) :
        (live ?? self.fallback(at: now, token: token, entries: self.readEntries()))
      let display = BusinessPendingEntry(date: now, count: active.count, scheme: active.scheme)
      let expiry = active.date.addingTimeInterval(6 * 60 * 60)
      let future = active.count != nil && expiry > now ? [self.missing(at: expiry)] : []
      completion(Timeline(entries: [display] + future, policy: .after(now.addingTimeInterval(15 * 60))))
    }
  }
}

struct BusinessPendingWidgetView: View {
  let entry: BusinessPendingEntry

  private var content: some View {
    VStack(spacing: 5) {
      Text(entry.count.map { String($0) } ?? "–")
        .font(.system(size: 76, weight: .bold))
        .monospacedDigit()
        .minimumScaleFactor(0.35)
        .lineLimit(1)
        .foregroundStyle(Color.white)
        .accessibilityLabel(entry.count.map { String($0) } ?? "Sayı henüz alınamadı")
      Text("Bekleyen Başvurular")
        .font(.system(size: 12, weight: .medium))
        .multilineTextAlignment(.center)
        .foregroundStyle(Color.white)
        .lineLimit(2)
    }
    .padding(12)
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .widgetURL(URL(string: entry.scheme + "://pending-applications"))
  }

  @ViewBuilder
  var body: some View {
    if #available(iOSApplicationExtension 17.0, *) {
      content.containerBackground(Color.black, for: .widget)
    } else {
      content.background(Color.black)
    }
  }
}

struct PendingApplicationsWidget: Widget {
  var body: some WidgetConfiguration {
    StaticConfiguration(kind: businessPendingKind, provider: BusinessPendingTimelineProvider()) { entry in
      BusinessPendingWidgetView(entry: entry)
    }
    .configurationDisplayName("Bekleyen Başvurular")
    .description("Onay bekleyen B2B firma başvurularının sayısı.")
    .supportedFamilies([.systemSmall])
    .contentMarginsDisabled()
  }
}
