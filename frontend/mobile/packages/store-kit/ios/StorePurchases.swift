import Foundation
import StoreKit

/// StoreKit 2, reduced to what the apps need. No Expo in here, so it type-checks on its own.
///
/// Nothing is decided on the phone: a transaction goes to our server exactly as Apple signed it,
/// and is finished only after the server says it was delivered. Until then StoreKit keeps handing
/// it back, so a purchase survives a crash, a lost connection or a phone that dies mid-payment.
@available(iOS 15.0, macOS 12.0, *)
enum StorePurchases {
  enum Failure: LocalizedError {
    case productNotFound
    case unknownResult

    var errorDescription: String? {
      switch self {
      case .productNotFound: return "This plan is not available in the App Store right now."
      case .unknownResult: return "The App Store gave an unexpected answer. Try again."
      }
    }
  }

  static func products(ids: [String]) async throws -> [[String: String]] {
    try await Product.products(for: ids).map { product in
      ["id": product.id, "displayPrice": product.displayPrice]
    }
  }

  /// `accountToken` is the server's id for this purchase. Apple signs it into the transaction.
  static func purchase(id: String, accountToken: UUID) async throws -> [String: Any] {
    guard let product = try await Product.products(for: [id]).first else {
      throw Failure.productNotFound
    }
    switch try await product.purchase(options: [.appAccountToken(accountToken)]) {
    case .success(let result):
      return ["status": "purchased", "transaction": describe(result)]
    case .userCancelled:
      return ["status": "cancelled"]
    case .pending:
      // Ask to Buy, or a bank step. It arrives later through `updates`.
      return ["status": "pending"]
    @unknown default:
      throw Failure.unknownResult
    }
  }

  static func unfinished() async -> [[String: String]] {
    var found: [[String: String]] = []
    for await result in Transaction.unfinished {
      found.append(describe(result))
    }
    return found
  }

  static func finish(transactionId: String) async -> Bool {
    for await result in Transaction.unfinished
    where String(result.unsafePayloadValue.id) == transactionId {
      await result.unsafePayloadValue.finish()
      return true
    }
    return false
  }

  /// Calls back for every transaction that arrives on its own, until the task is cancelled.
  static func listen(_ onTransaction: @escaping ([String: String]) -> Void) -> Task<Void, Never> {
    Task.detached {
      for await result in Transaction.updates {
        onTransaction(describe(result))
      }
    }
  }

  /// "Unsafe" means unchecked by the phone. The server checks the signature itself.
  private static func describe(_ result: VerificationResult<Transaction>) -> [String: String] {
    [
      "transactionId": String(result.unsafePayloadValue.id),
      "signedTransaction": result.jwsRepresentation,
    ]
  }
}
