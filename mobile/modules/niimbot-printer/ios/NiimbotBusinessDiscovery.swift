import Foundation
import CoreBluetooth

// Dedicated Business discovery. Existing RMA callers keep the original SDK scan.
final class NiimbotBusinessDiscovery: NSObject, CBCentralManagerDelegate {
  private enum Phase: Equatable { case idle, waitingForBluetooth, sdk, retryDelay, fallback }
  private var phase: Phase = .idle
  private var manager: CBCentralManager?
  private var completion: ((Result<[[String: Any?]], Error>) -> Void)?
  private var timeout: DispatchWorkItem?
  private var session = UUID()
  private var currentAttempt = 0
  // Common NIIMBOT BLE service (community-documented, not guaranteed on every model).
  // Use it in addition to names, never as a fabricated printer identity.
  private static let printerService = CBUUID(string: "E7810A71-73AE-499D-8C15-FAA9AEF0C3F2")
  private var discovered: [String: [String: Any?]] = [:]
  private var seenPeripherals = Set<UUID>()
  private var namedPeripherals = Set<UUID>()
  private var servicePeripherals = Set<UUID>()
  private var systemConnected = Set<UUID>()

  func scan(completion: @escaping (Result<[[String: Any?]], Error>) -> Void) {
    DispatchQueue.main.async {
      guard self.phase == .idle else {
        completion(.failure(NiimbotNativeError.connectionFailed("Yazıcı taraması zaten devam ediyor.")))
        return
      }
      self.session = UUID()
      self.completion = completion
      self.phase = .waitingForBluetooth
      self.discovered.removeAll()
      self.seenPeripherals.removeAll()
      self.namedPeripherals.removeAll()
      self.servicePeripherals.removeAll()
      self.systemConnected.removeAll()
      // Wait for CoreBluetooth authorization and poweredOn before invoking JCAPI.
      self.schedule(after: 20) { [weak self] in
        self?.finish(.failure(NiimbotNativeError.connectionFailed("Bluetooth hazır olmadı. İzni ve Bluetooth ayarını kontrol edip tekrar arayın.")))
      }
      self.manager = CBCentralManager(delegate: self, queue: .main, options: [
        CBCentralManagerOptionShowPowerAlertKey: false,
      ])
    }
  }

  func centralManagerDidUpdateState(_ central: CBCentralManager) {
    guard central === manager, phase != .idle else { return }
    switch central.state {
    case .poweredOn:
      if phase == .waitingForBluetooth {
        collectConnectedPrinters(central)
        // JCAPI first, but retain a system-connected printer even when the SDK scan is empty.
        scanSDK(attempt: 1)
      }
    case .poweredOff:
      finish(.failure(NiimbotNativeError.bluetoothOff))
    case .unauthorized:
      finish(.failure(NiimbotNativeError.connectionFailed("iPhone Ayarlar → Gizlilik ve Güvenlik → Bluetooth bölümünde Çalışkan Business iznini açın.")))
    case .unsupported:
      finish(.failure(NiimbotNativeError.connectionFailed("Bu iPhone Bluetooth LE yazıcı taramasını desteklemiyor.")))
    case .unknown, .resetting:
      // CoreBluetooth may be initializing immediately after the permission prompt.
      break
    @unknown default:
      finish(.failure(NiimbotNativeError.connectionFailed("Bluetooth durumu doğrulanamadı.")))
    }
  }

  private func scanSDK(attempt: Int) {
    guard manager?.state == .poweredOn else {
      finish(.failure(NiimbotNativeError.connectionFailed("Bluetooth taramaya hazır değil. Tekrar arayın.")))
      return
    }
    phase = .sdk
    currentAttempt = attempt
    let currentSession = session
    schedule(after: 18) { [weak self] in
      self?.startFallback()
    }
    NiimbotPrintEngine.shared.scanPrinters { [weak self] result in
      DispatchQueue.main.async {
        guard let self, self.session == currentSession, self.phase == .sdk, self.currentAttempt == attempt else { return }
        self.timeout?.cancel()
        switch result {
        case .failure:
          self.startFallback()
        case .success(let printers):
          if !printers.isEmpty {
            self.finish(.success(printers))
          } else if attempt == 1 {
            self.phase = .retryDelay
            self.schedule(after: 1.5) { [weak self] in self?.scanSDK(attempt: 2) }
          } else {
            // SDK may omit a printer it has not cached. Try an independent BLE
            // discovery using its advertised name; do not fabricate devices.
            self.startFallback()
          }
        }
      }
    }
  }

  private func startFallback() {
    guard let manager, manager.state == .poweredOn else {
      finish(.failure(NiimbotNativeError.connectionFailed("Bluetooth bağlantısı kesildi. Tekrar arayın.")))
      return
    }
    phase = .fallback
    collectConnectedPrinters(manager)
    // Repeated advertising packets may expose the local name or service later.
    // Keep the foreground scan bounded and deduplicate by real identifier.
    manager.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: true])
    schedule(after: 15) { [weak self] in
      guard let self else { return }
      let printers = self.discovered.values.sorted {
        (($0["name"] as? String) ?? "") < (($1["name"] as? String) ?? "")
      }
      if printers.isEmpty {
        let summary = "Tarama: \(self.seenPeripherals.count) BLE cihazı, \(self.namedPeripherals.count) isimli, \(self.servicePeripherals.count) NIIMBOT servis eşleşmesi, \(self.systemConnected.count) sisteme bağlı NIIMBOT."
        self.finish(.failure(NiimbotNativeError.connectionFailed("Bluetooth açık fakat yazıcı bulunamadı. " + summary + " NIIMBOT uygulamasında bağlantıyı kesin, uygulamayı kapatıp yazıcıyı yeniden açın. Tam Bluetooth cihaz adını biliyorsanız elle bağlanmayı deneyin.")))
      } else {
        self.finish(.success(printers))
      }
    }
  }

  private func recognizedName(_ name: String) -> Bool {
    let value = name.uppercased()
    return value.contains("D110") || value.contains("NIIMBOT") || value.hasPrefix("D11")
  }

  private func collectConnectedPrinters(_ central: CBCentralManager) {
    // Apple returns peripherals connected by this or another app. They may
    // not be advertising, so an ordinary scan alone can miss them completely.
    for peripheral in central.retrieveConnectedPeripherals(withServices: [Self.printerService]) {
      systemConnected.insert(peripheral.identifier)
      servicePeripherals.insert(peripheral.identifier)
      remember(peripheral: peripheral, names: [peripheral.name], serviceMatched: true, rssi: nil, connected: true)
    }
  }

  private func remember(peripheral: CBPeripheral, names: [String?], serviceMatched: Bool, rssi: Int?, connected: Bool) {
    let names = names.compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }.filter { !$0.isEmpty }
    if !names.isEmpty { namedPeripherals.insert(peripheral.identifier) }
    // Prefer the real advertised model name. Service matching permits other
    // actual names, but a nameless peripheral is not a valid JCAPI openPrinter argument.
    guard let name = names.first(where: recognizedName) ?? (serviceMatched ? names.first : nil) else { return }
    let alreadyConnected = discovered[name]?["systemConnected"] as? Bool ?? false
    discovered[name] = [
      "id": name,
      "name": name,
      "model": NiimbotNativeError.inferModel(from: name),
      "rssi": rssi,
      "source": "bluetooth",
      "systemConnected": connected || alreadyConnected,
    ]
  }

  func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                      advertisementData: [String: Any], rssi RSSI: NSNumber) {
    guard central === manager, phase == .fallback else { return }
    seenPeripherals.insert(peripheral.identifier)
    let advertisedServices = (advertisementData[CBAdvertisementDataServiceUUIDsKey] as? [CBUUID]) ?? []
    let overflowServices = (advertisementData[CBAdvertisementDataOverflowServiceUUIDsKey] as? [CBUUID]) ?? []
    let solicitedServices = (advertisementData[CBAdvertisementDataSolicitedServiceUUIDsKey] as? [CBUUID]) ?? []
    let serviceData = (advertisementData[CBAdvertisementDataServiceDataKey] as? [CBUUID: Data]) ?? [:]
    let serviceMatched = (advertisedServices + overflowServices + solicitedServices + Array(serviceData.keys)).contains(Self.printerService)
    if serviceMatched { servicePeripherals.insert(peripheral.identifier) }
    remember(peripheral: peripheral,
             names: [advertisementData[CBAdvertisementDataLocalNameKey] as? String, peripheral.name],
             serviceMatched: serviceMatched || servicePeripherals.contains(peripheral.identifier),
             rssi: RSSI.intValue == 127 ? nil : RSSI.intValue,
             connected: systemConnected.contains(peripheral.identifier))
  }

  private func schedule(after seconds: TimeInterval, _ action: @escaping () -> Void) {
    timeout?.cancel()
    let work = DispatchWorkItem(block: action)
    timeout = work
    DispatchQueue.main.asyncAfter(deadline: .now() + seconds, execute: work)
  }

  private func finish(_ result: Result<[[String: Any?]], Error>) {
    guard phase != .idle else { return }
    phase = .idle
    timeout?.cancel()
    timeout = nil
    if manager?.isScanning == true { manager?.stopScan() }
    manager?.delegate = nil
    manager = nil
    discovered.removeAll()
    let callback = completion
    completion = nil
    callback?(result)
  }
}
