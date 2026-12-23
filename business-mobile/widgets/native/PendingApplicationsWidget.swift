import Foundation
import SwiftUI
import WidgetKit

// Expo's app-side widget writer stores these property-list entries in the shared
// App Group. Render them with SwiftUI directly, without the Expo JS renderer.
private let businessPendingKind = "PendingApplicationsWidget"

struct BusinessPendingEntry: TimelineEntry {
  let date: Date
  let count: Int?
  var sales: Double? = nil
  let scheme: String
}

private let businessMaxAge: TimeInterval = 6 * 60 * 60

private var istanbulCalendar: Calendar {
  var calendar = Calendar(identifier: .gregorian)
  calendar.timeZone = TimeZone(identifier: "Europe/Istanbul") ?? TimeZone(secondsFromGMT: 3 * 60 * 60) ?? .current
  return calendar
}

private func businessSalesText(_ sales: Double?) -> String {
  guard let sales else { return "–" }
  let millions = sales >= 1_000_000
  let formatter = NumberFormatter()
  formatter.locale = Locale(identifier: "tr_TR")
  formatter.numberStyle = .decimal
  formatter.maximumFractionDigits = millions ? 2 : 0
  let text = formatter.string(from: NSNumber(value: millions ? sales / 1_000_000 : sales)) ?? "–"
  return text + (millions ? " Mn ₺" : " ₺")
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
      let amount = (props["sales"] as? NSNumber)?.doubleValue
      let sales: Double? = amount.flatMap { $0.isFinite && $0 >= 0 ? $0 : nil }
      return BusinessPendingEntry(date: Date(timeIntervalSince1970: time), count: count, sales: sales, scheme: scheme)
    }.sorted { $0.date < $1.date }
  }

  private func current(at now: Date, entries: [BusinessPendingEntry]) -> BusinessPendingEntry {
    guard let latest = entries.last(where: { $0.date <= now }) else { return missing(at: now) }
    return display(latest, at: now)
  }

  // Enforce expiry even if WidgetKit reloads a persisted entry. Yesterday's sales
  // must never be shown as today's.
  private func display(_ entry: BusinessPendingEntry, at now: Date) -> BusinessPendingEntry {
    let fresh = now.timeIntervalSince(entry.date) <= businessMaxAge
    let today = istanbulCalendar.isDate(entry.date, inSameDayAs: now)
    return BusinessPendingEntry(date: now, count: fresh ? entry.count : nil,
      sales: fresh && today ? entry.sales : nil, scheme: entry.scheme)
  }

  // Now, then the moments at which the day's sales and the whole entry stop being valid.
  private func timeline(for source: BusinessPendingEntry, at now: Date) -> [BusinessPendingEntry] {
    var result = [display(source, at: now)]
    let expiry = source.date.addingTimeInterval(businessMaxAge)
    guard source.count != nil, expiry > now else { return result }
    if let midnight = istanbulCalendar.date(byAdding: .day, value: 1, to: istanbulCalendar.startOfDay(for: now)),
      midnight < expiry {
      result.append(display(source, at: midnight))
    }
    result.append(BusinessPendingEntry(date: expiry, count: nil, scheme: source.scheme))
    return result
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
    return BusinessPendingEntry(date: updated, count: count, sales: cache["sales"] as? Double, scheme: defaultScheme)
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
      struct Payload: Decodable { let count: Int; let salesToday: Double? }
      guard http.statusCode == 200, let data,
        let value = try? JSONDecoder().decode(Payload.self, from: data), value.count >= 0
      else { completion(nil, false); return }
      let now = Date()
      let sales: Double? = value.salesToday.flatMap { $0.isFinite && $0 >= 0 ? $0 : nil }
      if let group = self.appGroup, self.credential() == token {
        var cache: [String: Any] = ["credential": token, "count": value.count, "updated": now]
        if let sales { cache["sales"] = sales }
        UserDefaults(suiteName: group)?.set(cache, forKey: self.cacheKey)
      }
      completion(BusinessPendingEntry(date: now, count: value.count, sales: sales, scheme: self.defaultScheme), false)
    }.resume()
  }

  func placeholder(in context: Context) -> BusinessPendingEntry { missing(at: Date()) }

  func getSnapshot(in context: Context, completion: @escaping (BusinessPendingEntry) -> Void) {
    let now = Date()
    let entries = readEntries()
    if let token = credential() { completion(display(fallback(at: now, token: token, entries: entries), at: now)) }
    else { completion(current(at: now, entries: entries)) }
  }

  func getTimeline(in context: Context, completion: @escaping (Timeline<BusinessPendingEntry>) -> Void) {
    let now = Date()
    let entries = readEntries()
    guard let token = credential() else {
      let latest = entries.last(where: { $0.date <= now }) ?? missing(at: now)
      completion(Timeline(entries: timeline(for: latest, at: now), policy: .after(now.addingTimeInterval(15 * 60))))
      return
    }
    liveEntry(token: token) { live, unauthorized in
      let now = Date()
      let active = unauthorized || self.credential() != token ? self.missing(at: now) :
        (live ?? self.fallback(at: now, token: token, entries: self.readEntries()))
      completion(Timeline(entries: self.timeline(for: active, at: now), policy: .after(now.addingTimeInterval(15 * 60))))
    }
  }
}

// Lock Screen: pending applications and today's paid sales in one widget.
struct BusinessLockScreenView: View {
  let entry: BusinessPendingEntry

  private func row(_ title: String, _ value: String, spoken: String) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: 4) {
      Text(title)
        .font(.system(size: 13, weight: .medium))
        .lineLimit(1)
        .minimumScaleFactor(0.8)
      Spacer(minLength: 2)
      Text(value)
        .font(.system(size: 18, weight: .bold))
        .monospacedDigit()
        .lineLimit(1)
        .minimumScaleFactor(0.6)
        .layoutPriority(1)
        .widgetAccentable()
    }
    .accessibilityElement(children: .ignore)
    .accessibilityLabel(title + ": " + spoken)
  }

  private var content: some View {
    VStack(spacing: 6) {
      row("Başvuru", entry.count.map { String($0) } ?? "–",
        spoken: entry.count.map { String($0) } ?? "henüz alınamadı")
      row("Bugün satış", businessSalesText(entry.sales),
        spoken: entry.sales == nil ? "henüz alınamadı" : businessSalesText(entry.sales))
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .widgetURL(URL(string: entry.scheme + "://pending-applications"))
  }

  @ViewBuilder
  var body: some View {
    if #available(iOSApplicationExtension 17.0, *) {
      content.containerBackground(Color.clear, for: .widget)
    } else {
      content
    }
  }
}

struct BusinessWidgetRootView: View {
  @Environment(\.widgetFamily) private var family
  let entry: BusinessPendingEntry

  @ViewBuilder
  var body: some View {
    if family == .accessoryRectangular {
      BusinessLockScreenView(entry: entry)
    } else {
      BusinessPendingWidgetView(entry: entry)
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
      BusinessWidgetRootView(entry: entry)
    }
    .configurationDisplayName("Başvurular ve Günlük Satış")
    .description("Bekleyen firma başvuruları. Kilit ekranında bugünkü satış tutarı da görünür.")
    .supportedFamilies([.systemSmall, .accessoryRectangular])
    .contentMarginsDisabled()
  }
}
