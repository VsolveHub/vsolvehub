import { requireOptionalNativeModule } from "expo";

/** A transaction exactly as Apple signed it. Only our server decides what it is worth. */
export interface StoreTransaction {
  transactionId: string;
  signedTransaction: string;
}

export type StorePurchaseResult =
  | { status: "purchased"; transaction: StoreTransaction }
  | { status: "cancelled" }
  | { status: "pending" };

export interface StoreKitModule {
  getProducts(ids: string[]): Promise<{ id: string; displayPrice: string }[]>;
  purchase(id: string, accountToken: string): Promise<StorePurchaseResult>;
  getUnfinished(): Promise<StoreTransaction[]>;
  finish(transactionId: string): Promise<boolean>;
  sync(): Promise<void>;
  addListener(event: "onTransaction", listener: (transaction: StoreTransaction) => void): { remove(): void };
}

/** Apple's store. `null` on Android and the web, and in an iPhone build made before this module. */
export function storeKit(): StoreKitModule | null {
  return requireOptionalNativeModule<StoreKitModule>("VsolveStoreKit");
}
