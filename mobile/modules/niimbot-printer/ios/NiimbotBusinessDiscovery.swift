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
  private var discovered: [String: [String: Any?]] = [:]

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
      self?.finish(.failure(NiimbotNativeError.connectionFailed("NIIMBOT taraması zaman aşımına uğradı. Yazıcıyı kapatıp açın ve tekrar arayın.")))
    }
    NiimbotPrintEngine.shared.scanPrinters { [weak self] result in
      DispatchQueue.main.async {
        guard let self, self.session == currentSession, self.phase == .sdk, self.currentAttempt == attempt else { return }
        self.timeout?.cancel()
        switch result {
        case .failure(let error):
          self.finish(.failure(error))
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
    manager.scanForPeripherals(withServices: nil, options: [CBCentralManagerScanOptionAllowDuplicatesKey: false])
    schedule(after: 8) { [weak self] in
      guard let self else { return }
      let printers = self.discovered.values.sorted {
        (($0["name"] as? String) ?? "") < (($1["name"] as? String) ?? "")
      }
      if printers.isEmpty {
        self.finish(.failure(NiimbotNativeError.connectionFailed("Bluetooth açık fakat NIIMBOT bulunamadı. NIIMBOT uygulamasını tamamen kapatın, yazıcıyı yeniden açın, iPhone'a yaklaştırın ve tekrar arayın.")))
      } else {
        self.finish(.success(printers))
      }
    }
  }

  func centralManager(_ central: CBCentralManager, didDiscover peripheral: CBPeripheral,
                      advertisementData: [String: Any], rssi RSSI: NSNumber) {
    guard central === manager, phase == .fallback else { return }
    let names = [advertisementData[CBAdvertisementDataLocalNameKey] as? String, peripheral.name]
      .compactMap { $0?.trimmingCharacters(in: .whitespacesAndNewlines) }
    // Only advertise known label-printer names; other nearby devices are ignored.
    guard let name = names.first(where: {
      let value = $0.uppercased()
      return value.hasPrefix("D110") || value.hasPrefix("NIIMBOT") || value.hasPrefix("D11")
    }) else { return }
    discovered[name] = [
      "id": name,
      "name": name,
      "model": NiimbotNativeError.inferModel(from: name),
      "rssi": RSSI.intValue == 127 ? nil : RSSI.intValue,
      "source": "bluetooth",
    ]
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
