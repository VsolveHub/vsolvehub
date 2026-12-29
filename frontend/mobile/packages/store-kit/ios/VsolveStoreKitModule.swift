import ExpoModulesCore
import StoreKit

public class VsolveStoreKitModule: Module {
  private var updates: Task<Void, Never>?

  public func definition() -> ModuleDefinition {
    Name("VsolveStoreKit")

    Events("onTransaction")

    OnStartObserving {
      self.updates?.cancel()
      self.updates = StorePurchases.listen { [weak self] transaction in
        self?.sendEvent("onTransaction", transaction)
      }
    }

    OnStopObserving {
      self.updates?.cancel()
      self.updates = nil
    }

    AsyncFunction("getProducts") { (ids: [String]) async throws -> [[String: String]] in
      try await StorePurchases.products(ids: ids)
    }

    AsyncFunction("purchase") { (id: String, accountToken: UUID) async throws -> [String: Any] in
      try await StorePurchases.purchase(id: id, accountToken: accountToken)
    }

    AsyncFunction("getUnfinished") { () async -> [[String: String]] in
      await StorePurchases.unfinished()
    }

    AsyncFunction("finish") { (transactionId: String) async -> Bool in
      await StorePurchases.finish(transactionId: transactionId)
    }

    /// Asks Apple again for this Apple Account's purchases. Shows Apple's sign-in, so only for a
    /// button the person taps.
    AsyncFunction("sync") { () async throws -> Void in
      try await AppStore.sync()
    }
  }
}
