import Foundation

enum NiimbotBarcodePrintMode: String {
  case product
  case package
}

private struct D110LabelLayout {
  // T12*40-155WHITE — 40 mm × 12 mm landscape. NIIMBOT app Direction Left ←
  // maps to getPaperInfo direction=3 → JCSDKCammodRotation270 per JCAPI.h rotation enum.
  static let boardWidth: Float = 40
  static let boardHeight: Float = 12
  static let boardRotate = 270
  static let productCodeType = 20 // CODE128 — fits 40×12 mm product labels
  static let packageCodeType = 20 // CODE128
  // JCAPI.h drawLableBarCode textPosition: 0=below, 1=above, 2=hidden
  static let textPositionBelow = 0
  static let shipmentEanPrefix = "869"

  static func shipmentEan13(from nineDigit: String) -> String? {
    guard nineDigit.range(of: "^\\d{9}$", options: .regularExpression) != nil else { return nil }
    let body = shipmentEanPrefix + nineDigit
    var sum = 0
    for (index, character) in body.enumerated() {
      guard let digit = character.wholeNumberValue else { return nil }
      sum += (index % 2 == 0) ? digit : digit * 3
    }
    let check = (10 - (sum % 10)) % 10
    return body + String(check)
  }

  static func productMetrics() -> (marginX: Float, marginY: Float, contentWidth: Float, fontSize: Float, textHeight: Float, blockHeight: Float) {
    let marginX: Float = 1.25
    let marginY: Float = 0.35
    let contentWidth = max(1, boardWidth - marginX * 2)
    // Larger human-readable digits under the bars: 2.1 mm text was too small to read on 12 mm labels.
    let textHeight: Float = 3.3
    let fontSize: Float = 3.1
    let blockHeight = boardHeight - marginY * 2
    return (marginX, marginY, contentWidth, fontSize, textHeight, blockHeight)
  }

  static func packageMetrics(for value: String) -> (marginX: Float, marginY: Float, contentWidth: Float, fontSize: Float, textHeight: Float, blockHeight: Float, textPosition: Int) {
    let marginX: Float = 1.1
    let marginY: Float = 0.3
    let contentWidth = max(1, boardWidth - marginX * 2)
    let length = value.count

    var fontSize: Float = 2.0
    var textHeight: Float = 2.0
    if length > 18 {
      fontSize = 1.65
      textHeight = 1.75
    }
    if length > 24 {
      fontSize = 1.4
      textHeight = 1.55
    }
    if length > 32 {
      fontSize = 1.2
      textHeight = 1.35
    }

    let blockHeight = boardHeight - marginY * 2
    return (marginX, marginY, contentWidth, fontSize, textHeight, blockHeight, textPositionBelow)
  }
}

private final class PrintSession {
  let id = UUID()
  let expectedCopies: Int
  let requiresConfirmedCompletion: Bool
  private var endRequested = false
  private var rejecting = false
  var completion: ((Result<Void, Error>) -> Void)?
  private(set) var finished = false
  private var timeoutWorkItem: DispatchWorkItem?

  init(expectedCopies: Int, requiresConfirmedCompletion: Bool, completion: @escaping (Result<Void, Error>) -> Void) {
    self.expectedCopies = expectedCopies
    self.requiresConfirmedCompletion = requiresConfirmedCompletion
    self.completion = completion
  }

  func finish(_ result: Result<Void, Error>, on engine: NiimbotPrintEngine) {
    guard !finished else { return }
    finished = true
    timeoutWorkItem?.cancel()
    timeoutWorkItem = nil
    engine.clearActiveSessionIfMatches(self)
    completion?(result)
    completion = nil
  }

  // Commit acknowledgement and count callbacks can both arrive for the same job.
  func completeJob(on engine: NiimbotPrintEngine) {
    guard !finished, !endRequested else { return }
    endRequested = true
    // The printer already acknowledged the committed label. Some D110 firmware never calls
    // back from endPrint, which left the Business print window stuck until the 35 s timeout.
    DispatchQueue.main.asyncAfter(deadline: .now() + 6) { [weak self, weak engine] in
      guard let self, let engine, !self.finished else { return }
      self.finish(.success(()), on: engine)
    }
    NiimbotJCAPIBridge.endPrint { [weak self, weak engine] success in
      DispatchQueue.main.async {
        guard let self, let engine, !self.finished else { return }
        if success {
          self.finish(.success(()), on: engine)
        } else {
          self.finish(.failure(NiimbotNativeError.printFailed("Yazıcı baskının tamamlandığını onaylamadı.")), on: engine)
        }
      }
    }
  }

  func rejectJob(_ error: Error, on engine: NiimbotPrintEngine) {
    guard !finished, !rejecting else { return }
    rejecting = true
    if requiresConfirmedCompletion { NiimbotJCAPIBridge.cancelJob { _ in } }
    finish(.failure(error), on: engine)
  }

  func scheduleFallbackTimeout(on engine: NiimbotPrintEngine) {
    let work = DispatchWorkItem { [weak self, weak engine] in
      guard let self, let engine, !self.finished else { return }
      if self.requiresConfirmedCompletion {
        self.rejectJob(NiimbotNativeError.printFailed("Yazıcıdan baskı onayı alınamadı. Etiket çıkıp çıkmadığını kontrol edin."), on: engine)
      } else {
        NiimbotJCAPIBridge.endPrint { _ in
          self.finish(.success(()), on: engine)
        }
      }
    }
    timeoutWorkItem = work
    DispatchQueue.main.asyncAfter(deadline: .now() + (requiresConfirmedCompletion ? 35 : 12), execute: work)
  }
}

final class NiimbotPrintEngine {
  static let shared = NiimbotPrintEngine()

  private let queue = DispatchQueue(label: "com.caliskangroup.rma.niimbot", qos: .userInitiated)
  private var printBusy = false
  private var connectedPrinterName: String?
  private var activeSession: PrintSession?

  private init() {}

  func isIntegrationAvailable() -> Bool {
    NiimbotFontLoader.hasBundledFonts()
  }

  func scanPrinters(completion: @escaping (Result<[[String: Any?]], Error>) -> Void) {
    runOnMain {
      NiimbotJCAPIBridge.scanBluetoothPrinters { names in
        var results: [[String: Any?]] = []
        var seen = Set<String>()

        for name in names {
          let trimmed = name.trimmingCharacters(in: .whitespacesAndNewlines)
          guard !trimmed.isEmpty, !seen.contains(trimmed) else { continue }
          seen.insert(trimmed)
          results.append([
            "id": trimmed,
            "name": trimmed,
            "model": NiimbotNativeError.inferModel(from: trimmed),
            "rssi": nil,
          ])
        }

        completion(.success(results))
      }
    }
  }

  func connect(printerId: String, completion: @escaping (Result<Void, Error>) -> Void) {
    let printerName = printerId.trimmingCharacters(in: .whitespacesAndNewlines)
    guard !printerName.isEmpty else {
      completion(.failure(NiimbotNativeError.printerNotFound))
      return
    }

    runOnMain {
      NiimbotJCAPIBridge.openPrinter(printerName) { [weak self] success in
        if success {
          self?.connectedPrinterName = printerName
          completion(.success(()))
        } else {
          completion(.failure(NiimbotNativeError.connectionFailed("Yazıcı bağlantısı kurulamadı.")))
        }
      }
    }
  }

  func disconnect() {
    runOnMain {
      NiimbotJCAPIBridge.closePrinter()
      self.connectedPrinterName = nil
    }
  }

  func connectionStatus() -> [String: Any?] {
    let state = NiimbotJCAPIBridge.connectingState()
    let name = NiimbotJCAPIBridge.connectingPrinterName()?.trimmingCharacters(in: .whitespacesAndNewlines)
    let connected = state == 1 && !(name ?? "").isEmpty

    if connected, let name {
      connectedPrinterName = name
      return [
        "connected": true,
        "printer": [
          "id": name,
          "name": name,
          "model": NiimbotNativeError.inferModel(from: name),
          "rssi": nil,
        ],
      ]
    }

    return ["connected": false, "printer": nil]
  }

  func printBarcodeLabel(
    value: String,
    mode: NiimbotBarcodePrintMode,
    widthMm: Double,
    heightMm: Double,
    copies: Int,
    requiresConfirmedCompletion: Bool = false,
    completion: @escaping (Result<Void, Error>) -> Void
  ) {
    let cleaned = value.trimmingCharacters(in: .whitespacesAndNewlines)

    switch mode {
    case .product:
      guard cleaned.range(of: "^\\d{9}$", options: .regularExpression) != nil else {
        completion(.failure(NiimbotNativeError.invalidBarcode("Ürün barkodu 9 haneli olmalıdır.")))
        return
      }
      guard cleaned.uppercased().hasPrefix("RMA") == false else {
        completion(.failure(NiimbotNativeError.invalidBarcode("Ürün barkodu RMA/koli formatında olamaz.")))
        return
      }
    case .package:
      guard cleaned.range(of: "^\\d{9}$", options: .regularExpression) != nil else {
        completion(.failure(NiimbotNativeError.invalidBarcode("Koli barkodu 9 haneli rakam olmalıdır.")))
        return
      }
    }

    let status = connectionStatus()
    guard (status["connected"] as? Bool) == true else {
      completion(.failure(NiimbotNativeError.notConnected))
      return
    }

    queue.async { [weak self] in
      guard let self else { return }
      if self.printBusy {
        completion(.failure(NiimbotNativeError.printBusy))
        return
      }
      self.printBusy = true

      do {
        try NiimbotFontLoader.ensureFontsReady()
      } catch {
        self.printBusy = false
        completion(.failure(error))
        return
      }

      let totalCopies = max(1, min(copies, 100))
      let labelWidth = Float(widthMm > 0 ? widthMm : Double(D110LabelLayout.boardWidth))
      let labelHeight = Float(heightMm > 0 ? heightMm : Double(D110LabelLayout.boardHeight))

      guard labelWidth == D110LabelLayout.boardWidth, labelHeight == D110LabelLayout.boardHeight else {
        self.printBusy = false
        completion(.failure(NiimbotNativeError.printFailed("D110-M etiket boyutu 40×12 mm olmalıdır.")))
        return
      }

      let session = PrintSession(expectedCopies: totalCopies, requiresConfirmedCompletion: requiresConfirmedCompletion, completion: completion)
      self.activeSession = session

      self.runOnMain {
        // Business must time out safely even if startJob never invokes a callback.
        if session.requiresConfirmedCompletion { session.scheduleFallbackTimeout(on: self) }
        self.registerPrintMonitoring(session: session)

        NiimbotJCAPIBridge.setTotalQuantityOfPrints(totalCopies)
        NiimbotJCAPIBridge.startJob(withDensity: 2, paperStyle: 1, completion: { [weak self] started in
          guard let self else { return }
          self.runOnMain {
            guard self.activeSession?.id == session.id, !session.finished else { return }
            guard started else {
              session.rejectJob(NiimbotNativeError.printFailed("Yazdırma işi başlatılamadı."), on: self)
              return
            }
  
            NiimbotJCAPIBridge.initDrawingBoard(
              withWidth: D110LabelLayout.boardWidth,
              height: D110LabelLayout.boardHeight,
              horizontalShift: 0,
              verticalShift: 0,
              rotate: Int32(D110LabelLayout.boardRotate)
            )
  
            let metrics: (marginX: Float, marginY: Float, contentWidth: Float, fontSize: Float, textHeight: Float, blockHeight: Float, textPosition: Int)
            let barcodeText = cleaned
            let codeType: Int
  
            switch mode {
            case .product:
              let product = D110LabelLayout.productMetrics()
              metrics = (product.marginX, product.marginY, product.contentWidth, product.fontSize, product.textHeight, product.blockHeight, D110LabelLayout.textPositionBelow)
              codeType = D110LabelLayout.productCodeType
            case .package:
              let product = D110LabelLayout.productMetrics()
              metrics = (product.marginX, product.marginY, product.contentWidth, product.fontSize, product.textHeight, product.blockHeight, D110LabelLayout.textPositionBelow)
              codeType = D110LabelLayout.productCodeType
            }
  
            let drawn = NiimbotJCAPIBridge.drawBarcode(
              at: metrics.marginX,
              y: metrics.marginY,
              width: metrics.contentWidth,
              height: metrics.blockHeight,
              text: barcodeText,
              fontSize: metrics.fontSize,
              rotate: Int32(0),
              codeType: Int32(codeType),
              textHeight: metrics.textHeight,
              textPosition: Int32(metrics.textPosition)
            )
  
            guard drawn else {
              session.rejectJob(NiimbotNativeError.printFailed("Code 128 etiketi oluşturulamadı."), on: self)
              return
            }
  
            guard let json = NiimbotJCAPIBridge.generateLabelJson(), !json.isEmpty else {
              session.rejectJob(NiimbotNativeError.printFailed("Etiket verisi oluşturulamadı."), on: self)
              return
            }
  
            if !session.requiresConfirmedCompletion { session.scheduleFallbackTimeout(on: self) }
  
            NiimbotJCAPIBridge.sendLabelJson(json, withCopyCount: Int32(totalCopies)) { [weak self] success in
              DispatchQueue.main.async {
                guard let self, self.activeSession?.id == session.id, !session.finished else { return }
                if !success {
                  session.rejectJob(NiimbotNativeError.printFailed("Barkod yazdırılamadı. Yazıcı bağlantısını kontrol edin."), on: self)
                } else if session.requiresConfirmedCompletion {
                  // D110 label printers may not report price-tag print counts.
                  // JCAPI commit result is the completion callback for the submitted task.
                  session.completeJob(on: self)
                }
              }
            }
          }
        })
      }
    }
  }

  fileprivate func clearActiveSessionIfMatches(_ session: PrintSession) {
    if activeSession?.id == session.id {
      activeSession = nil
      printBusy = false
    }
  }

  private func validatePackageBarcode(_ value: String) -> Bool {
    value.range(of: "^\\d{9}$", options: .regularExpression) != nil
  }

  private func registerPrintMonitoring(session: PrintSession) {
    NiimbotJCAPIBridge.getPrintingCountInfo { [weak self] info in
      guard let self, !session.requiresConfirmedCompletion, self.activeSession?.id == session.id, !session.finished else { return }
      guard
        let dict = info as? [String: Any],
        let totalCountRaw = dict["totalCount"],
        let totalCount = Int("\(totalCountRaw)"),
        totalCount >= session.expectedCopies,
        session.expectedCopies > 0
      else {
        return
      }

      DispatchQueue.main.async {
        guard self.activeSession?.id == session.id, !session.finished else { return }
        session.completeJob(on: self)
      }
    }

    NiimbotJCAPIBridge.getPrintingErrorInfo { [weak self] code in
      guard let self, self.activeSession?.id == session.id, !session.finished else { return }
      guard let mapped = NiimbotNativeError.mapPrintingErrorCode(code) else { return }
      DispatchQueue.main.async {
        guard self.activeSession?.id == session.id, !session.finished else { return }
        session.rejectJob(mapped, on: self)
      }
    }
  }

  private func runOnMain(_ work: @escaping () -> Void) {
    if Thread.isMainThread {
      work()
    } else {
      DispatchQueue.main.async(execute: work)
    }
  }
}
