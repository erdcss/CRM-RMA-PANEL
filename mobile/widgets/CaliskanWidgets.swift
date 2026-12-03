import WidgetKit
import SwiftUI
import ImageIO
import UIKit

private let accent = Color(red: 1, green: 0.8, blue: 0)
private let origin = URL(string: "https://b2b.ecalisgan.com")!
private let group = "group.com.caliskangroup.rma.widgets"
private let snapshotKey = "orderSummaryV1"
private enum Mode: String { case arrivals, flash, offers, orders
    var title: String {
        switch self { case .arrivals: return "Yeni Gelen Ürünler"; case .flash: return "Flash Ürünler"; case .offers: return "Günün Fırsatları"; case .orders: return "Sipariş Takibi" }
    }
    var route: URL {
        let path: String
        switch self { case .arrivals: path = "widget-entry?target=arrivals"; case .flash: path = "widget-entry?target=flash"; case .offers: path = "widget-entry?target=offers"; case .orders: path = "widget-entry?target=orders" }
        return URL(string: "caliskanb2b://" + path)!
    }
}
private struct Item {
    let id: String
    let name: String
    let picture: UIImage?
    var url: URL { URL(string: "caliskanb2b://widget-entry?target=product&id=" + id) ?? Mode.offers.route }
}
private struct Counts: Codable {
    let preparing: Int
    let shipped: Int
    let delivered: Int
    let updatedAt: Double
}
private struct Entry: TimelineEntry {
    let date: Date
    let count: Int?
    let items: [Item]
    let orders: Counts?
    let expires: Date?
    static func empty(_ date: Date = Date()) -> Entry { Entry(date: date, count: nil, items: [], orders: nil, expires: nil) }
}
private func parseDate(_ value: Any?) -> Date? {
    guard let s = value as? String else { return nil }
    let f = ISO8601DateFormatter()
    f.formatOptions = [.withInternetDateTime, .withFractionalSeconds]
    return f.date(from: s) ?? ISO8601DateFormatter().date(from: s)
}
private func number(_ value: Any?) -> Double {
    if let n = value as? NSNumber { return n.doubleValue }
    if let s = value as? String { return Double(s) ?? 0 }
    return 0
}
private func identifier(_ value: Any?) -> String {
    if let n = value as? NSNumber { return n.stringValue }
    return value as? String ?? ""
}
private func validID(_ value: String) -> Bool {
    value.range(of: "^[A-Za-z0-9._-]{1,100}$", options: .regularExpression) != nil
}
// Public catalog only: no bearer tokens, session cookies, or trade prices.
private func publicJSON(_ path: String) async throws -> Any {
    let configuration = URLSessionConfiguration.ephemeral
    configuration.httpShouldSetCookies = false
    configuration.httpCookieStorage = nil
    configuration.urlCache = nil
    configuration.timeoutIntervalForRequest = 7
    configuration.timeoutIntervalForResource = 10
    let session = URLSession(configuration: configuration)
    defer { session.finishTasksAndInvalidate() }
    let url = URL(string: path, relativeTo: origin)!.absoluteURL
    let (data, response) = try await session.data(from: url)
    guard let http = response as? HTTPURLResponse, http.statusCode == 200,
          http.url?.host == origin.host, data.count <= 8_000_000 else { throw URLError(.badServerResponse) }
    return try JSONSerialization.jsonObject(with: data)
}
private func thumbnail(_ product: [String: Any]) async -> UIImage? {
    let value = (product["image_data"] as? String) ?? (product["images"] as? [String])?.first
    guard let value, !value.isEmpty else { return nil }
    var data: Data?
    if value.hasPrefix("data:image/"), value.count < 2_000_000, let comma = value.firstIndex(of: ",") {
        data = Data(base64Encoded: String(value[value.index(after: comma)...]))
    } else if let url = URL(string: value, relativeTo: origin)?.absoluteURL,
              url.scheme == "https", url.host == origin.host {
        let config = URLSessionConfiguration.ephemeral
        config.httpShouldSetCookies = false; config.httpCookieStorage = nil; config.timeoutIntervalForResource = 4
        let session = URLSession(configuration: config)
        defer { session.finishTasksAndInvalidate() }
        if let (bytes, response) = try? await session.data(from: url),
           (response as? HTTPURLResponse)?.statusCode == 200, response.url?.host == origin.host,
           bytes.count < 3_000_000 { data = bytes }
    }
    guard let data, let source = CGImageSourceCreateWithData(data as CFData, nil),
          let image = CGImageSourceCreateThumbnailAtIndex(source, 0, [
              kCGImageSourceCreateThumbnailFromImageAlways: true,
              kCGImageSourceThumbnailMaxPixelSize: 160,
              kCGImageSourceCreateThumbnailWithTransform: true
          ] as CFDictionary) else { return nil }
    return UIImage(cgImage: image)
}
private struct Provider: TimelineProvider {
    let mode: Mode
    func placeholder(in context: Context) -> Entry { .empty() }
    func getSnapshot(in context: Context, completion: @escaping (Entry) -> Void) { completion(.empty()) }
    func getTimeline(in context: Context, completion: @escaping (Timeline<Entry>) -> Void) {
        Task {
            let now = Date()
            let entry = await load(now)
            var entries = [entry]
            let refresh = now.addingTimeInterval(30 * 60)
            if let expiry = entry.expires, expiry > now {
                entries.append(.empty(expiry))
            }
            completion(Timeline(entries: entries, policy: .after(refresh)))
        }
    }
    private func load(_ now: Date) async -> Entry {
        if mode == .orders {
            guard let data = UserDefaults(suiteName: group)?.string(forKey: snapshotKey)?.data(using: .utf8),
                  let counts = try? JSONDecoder().decode(Counts.self, from: data),
                  counts.preparing >= 0, counts.shipped >= 0, counts.delivered >= 0 else { return .empty(now) }
            let expiry = Date(timeIntervalSince1970: counts.updatedAt / 1000).addingTimeInterval(60 * 60)
            guard expiry > now else { return .empty(now) }
            return Entry(date: now, count: nil, items: [], orders: counts, expires: expiry)
        }
        guard let rows = try? await publicJSON("/api/b2b/products?compact=1") as? [[String: Any]] else { return .empty(now) }
        let catalog = rows.filter { validID(identifier($0["id"])) && ($0["name"] as? String)?.isEmpty == false }
        let available = catalog.filter { number($0["stock"]) >= max(1,number($0["min_order_qty"])) * max(1,number($0["units_per_box"])) }
        let arrivals = catalog.filter { p in
            guard let date = parseDate(p["created_at"]) else { return false }
            return date <= now && date > now.addingTimeInterval(-86400)
        }
        let flash = available.filter { p in
            guard let end = parseDate(p["timed_campaign_end_at"]) else { return false }
            return !identifier(p["timed_campaign_id"]).isEmpty && end > now
        }
        var selection: [[String: Any]] = []
        var count: Int? = nil
        var expiry: Date? = nil
        switch mode {
        case .arrivals: selection = arrivals; count = arrivals.count
        case .flash:
            selection = flash; count = flash.count
            expiry = flash.compactMap { parseDate($0["timed_campaign_end_at"]) }.min()
        case .offers:
            if let home = try? await publicJSON("/api/public/homepage") as? [String: Any],
               let sections = home["homeSections"] as? [[String: Any]],
               let special = sections.first(where: { ($0["id"] as? String) == "special" && ($0["enabled"] as? Bool) == true }),
               let ids = special["productIds"] as? [Any] {
                selection = ids.compactMap { id in available.first { identifier($0["id"]) == identifier(id) } }
            }
            if selection.isEmpty { selection = flash }
            expiry = selection.compactMap { parseDate($0["timed_campaign_end_at"]) }.filter { $0 > now }.min()
        case .orders: break
        }
        var items: [Item] = []
        if mode == .offers {
            for product in selection.prefix(3) {
                items.append(Item(id: identifier(product["id"]), name: String((product["name"] as? String ?? "").prefix(90)), picture: await thumbnail(product)))
            }
        }
        return Entry(date: now, count: count, items: items, orders: nil, expires: expiry)
    }
}
private struct WidgetView: View {
    let mode: Mode
    let entry: Entry
    @Environment(\.widgetFamily) private var family
    private var dark: Bool { mode == .flash || mode == .orders }
    private var foreground: Color { dark ? .white : .black }
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            HStack {
                Text("ÇALIŞKAN B2B").font(.system(size: 11, weight: .black)).foregroundColor(dark ? accent : .black)
                Spacer()
                Image(systemName: "arrow.up.right").font(.caption2.weight(.bold)).foregroundColor(foreground)
            }
            if mode == .orders {
                Text(mode.title).font(.headline).foregroundColor(.white)
                if let counts = entry.orders {
                    HStack(spacing: 5) {
                        metric(counts.preparing, "Hazırlanıyor")
                        metric(counts.shipped, "Yolda")
                        metric(counts.delivered, "Teslim")
                    }.privacySensitive()
                } else { Text("Siparişlerini uygulamada görüntüle").font(.caption).foregroundColor(.white) }
            } else if mode == .offers {
                Text(mode.title).font(.headline)
                if entry.items.isEmpty { Text("Fırsatları keşfet").font(.caption) }
                else {
                    HStack(spacing: 5) {
                        ForEach(Array(entry.items.prefix(family == .systemSmall ? 1 : 3).enumerated()), id: \.offset) { _, item in
                            Link(destination: item.url) {
                                VStack(spacing: 3) {
                                    if let picture = item.picture {
                                        Image(uiImage: picture).resizable().scaledToFit().frame(height: 48)
                                    } else { Image(systemName: "shippingbox").font(.title2).frame(height: 48) }
                                    Text(item.name).font(.system(size: 10, weight: .semibold)).lineLimit(2)
                                }.frame(maxWidth: .infinity)
                            }.foregroundColor(.black)
                        }
                    }
                }
            } else {
                Image(systemName: mode == .flash ? "bolt.fill" : "shippingbox.fill").font(.title2).foregroundColor(dark ? accent : .black)
                Text(entry.count.map(String.init) ?? "—").font(.system(size: 31, weight: .black)).foregroundColor(dark ? accent : .black)
                Text(mode.title).font(.caption.weight(.bold)).foregroundColor(foreground)
                Text(mode == .arrivals ? "Son 24 saat" : "Aktif fırsatları keşfet").font(.caption2).foregroundColor(foreground)
            }
            Spacer(minLength: 0)
            Text("Güncelleme: " + entry.date.formatted(date: .omitted, time: .shortened)).font(.system(size: 8)).foregroundColor(foreground.opacity(0.7))
        }.foregroundColor(foreground).widgetURL(mode.route)
        .modifier(WidgetBackground(color: dark ? Color(red:0.07,green:0.07,blue:0.08) : mode == .arrivals ? accent : .white))
    }
    private func metric(_ value: Int, _ label: String) -> some View {
        VStack(spacing: 3) {
            Text(String(value)).font(.system(size: 22, weight: .black)).foregroundColor(accent)
            Text(label).font(.system(size: 9, weight: .medium)).foregroundColor(.white).lineLimit(1).minimumScaleFactor(0.7)
        }.frame(maxWidth: .infinity).padding(5).background(Color.white.opacity(0.09)).cornerRadius(8)
    }
}
private struct WidgetBackground: ViewModifier {
    let color: Color
    func body(content: Content) -> some View {
        if #available(iOS 17.0, *) { content.containerBackground(color, for: .widget) }
        else { content.padding(12).background(color) }
    }
}
private func catalogConfiguration(_ mode: Mode) -> some WidgetConfiguration {
    StaticConfiguration(kind: "caliskan." + mode.rawValue, provider: Provider(mode: mode)) { entry in
        WidgetView(mode: mode, entry: entry)
    }.configurationDisplayName(mode.title).description("Çalışkan B2B · " + mode.title)
     .supportedFamilies(mode == .orders ? [.systemMedium] : [.systemSmall, .systemMedium])
}
private struct ArrivalsWidget: Widget {
    var body: some WidgetConfiguration { catalogConfiguration(.arrivals) }
}
private struct FlashWidget: Widget {
    var body: some WidgetConfiguration { catalogConfiguration(.flash) }
}
private struct OffersWidget: Widget {
    var body: some WidgetConfiguration { catalogConfiguration(.offers) }
}
private struct OrdersWidget: Widget {
    var body: some WidgetConfiguration { catalogConfiguration(.orders) }
}
@main struct CaliskanWidgetBundle: WidgetBundle {
    var body: some Widget {
        ArrivalsWidget()
        FlashWidget()
        OffersWidget()
        OrdersWidget()
    }
}
