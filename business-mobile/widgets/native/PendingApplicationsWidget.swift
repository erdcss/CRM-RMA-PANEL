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

  func placeholder(in context: Context) -> BusinessPendingEntry { missing(at: Date()) }

  func getSnapshot(in context: Context, completion: @escaping (BusinessPendingEntry) -> Void) {
    completion(current(at: Date(), entries: readEntries()))
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<BusinessPendingEntry>) -> Void) {
    let now = Date()
    let entries = readEntries()
    let active = current(at: now, entries: entries)
    let future = entries.filter { $0.date > now }
    completion(Timeline(entries: [active] + future, policy: .after(now.addingTimeInterval(15 * 60))))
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
