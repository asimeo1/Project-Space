import { describe, expect, it } from "vitest";
import {
  assertInvoiceTransition,
  canTransitionInvoiceStatus,
  cryptoAtomicToUsdCents,
  detectForbiddenPrivateKeyMaterial,
  escapeCsvCellSafe,
  formatAtomicToDecimal,
  formatUsdCents,
  parseDecimalToAtomic,
  PROVISIONAL_SUPPORTER_MILESTONES,
  quoteUsdCentsToCryptoAtomic,
} from "./payments.js";

describe("Phase 10 shared exact financial math, state machines & safety guards", () => {
  it("converts USD cents to exact integer crypto atomic units with zero float drift", () => {
    // $5.00 USD at $50,000.00/BTC -> 0.0001 BTC = 10,000 sats
    const btcSats = quoteUsdCentsToCryptoAtomic(500, "BTC", 50_000_000_000n);
    expect(btcSats).toBe(10_000n);
    expect(formatAtomicToDecimal(btcSats, "BTC")).toBe("0.0001");

    // Round-trip back to USD cents
    const backUsd = cryptoAtomicToUsdCents(btcSats, "BTC", 50_000_000_000n);
    expect(backUsd).toBe(500);

    // $10,000.00 USD at $2,500.00/ETH -> 4 ETH
    const ethWei = quoteUsdCentsToCryptoAtomic(1_000_000, "ETH", 2_500_000_000n);
    expect(ethWei).toBe(4_000_000_000_000_000_000n);
    expect(formatAtomicToDecimal(ethWei, "ETH")).toBe("4");
    expect(parseDecimalToAtomic("4.0", "ETH")).toBe(ethWei);

    // $25.00 USD at $125.00/SOL -> 0.2 SOL = 200,000,000 lamports
    const solLamports = quoteUsdCentsToCryptoAtomic(2_500, "SOL", 125_000_000n);
    expect(solLamports).toBe(200_000_000n);
    expect(formatAtomicToDecimal(solLamports, "SOL")).toBe("0.2");

    expect(formatUsdCents(500)).toBe("$5.00");
    expect(formatUsdCents(1_000_000)).toBe("$10,000.00");
  });

  it("enforces formal invoice lifecycle state transitions", () => {
    expect(canTransitionInvoiceStatus("created", "awaiting_payment")).toBe(true);
    expect(canTransitionInvoiceStatus("awaiting_payment", "payment_detected")).toBe(true);
    expect(canTransitionInvoiceStatus("verified", "settled")).toBe(true);
    expect(canTransitionInvoiceStatus("completed", "refund_pending")).toBe(true);

    // Forbidden transitions
    expect(canTransitionInvoiceStatus("created", "completed")).toBe(false);
    expect(canTransitionInvoiceStatus("cancelled", "settled")).toBe(false);
    expect(canTransitionInvoiceStatus("refunded", "completed")).toBe(false);
    expect(canTransitionInvoiceStatus("fraud_invalidated", "verified")).toBe(false);
    expect(() => assertInvoiceTransition("cancelled", "completed")).toThrow(/Invalid invoice/);
  });

  it("blocks private keys, extended private keys, and seed phrases while permitting watch-only descriptors", () => {
    expect(
      detectForbiddenPrivateKeyMaterial(
        "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi",
      ),
    ).not.toBeNull();
    expect(
      detectForbiddenPrivateKeyMaterial(
        "tprv8ZgxMBicQKsPd1Q44tfDiZC98iYouKRC2CzjT3HGt1yYw2zuX2awTotzGAZQEAU9bi2M5MCj8iedP9MREPjUgpDEBwBgGi2C8eK5zNYeiX8",
      ),
    ).not.toBeNull();
    expect(
      detectForbiddenPrivateKeyMaterial(
        "0x4c0883a69102937d6231471b5dbb6204fe5129617082792ae468d01a3f362318",
      ),
    ).not.toBeNull();
    expect(
      detectForbiddenPrivateKeyMaterial(
        "abandon ability able about above absent absorb abstract absurd abuse access accident",
      ),
    ).not.toBeNull();

    // Watch-only extended public key & public testnet addresses must be allowed
    expect(
      detectForbiddenPrivateKeyMaterial(
        "tpubD6NzVbkrYhZ4XgiXtGrdW5XDAPFCL9h7we1vwNCpn8tGbBcgfVYjXyhWo4E1xkh56hjod1RhGjxbaTLV3X4FyWuejifB9jusQ46QzG87VKp",
      ),
    ).toBeNull();
    expect(
      detectForbiddenPrivateKeyMaterial("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx"),
    ).toBeNull();
  });

  it("neutralizes spreadsheet CSV formula injection payloads cleanly", () => {
    expect(escapeCsvCellSafe('=HYPERLINK("http://evil.example","click")')).toBe(
      '"\'=HYPERLINK(""http://evil.example"",""click"")"',
    );
    expect(escapeCsvCellSafe("+SUM(A1:A10)")).toBe("'+SUM(A1:A10)");
    expect(escapeCsvCellSafe("-2+3")).toBe("'-2+3");
    expect(escapeCsvCellSafe("@cmd")).toBe("'@cmd");
    expect(escapeCsvCellSafe("INV-ABC123")).toBe("INV-ABC123");
  });

  it("defines strictly ascending 10-tier supporter milestone ladder from $5 to $10,000", () => {
    expect(PROVISIONAL_SUPPORTER_MILESTONES).toHaveLength(10);
    expect(PROVISIONAL_SUPPORTER_MILESTONES[0]?.thresholdUsdCents).toBe(500);
    expect(PROVISIONAL_SUPPORTER_MILESTONES[9]?.thresholdUsdCents).toBe(1_000_000);
    for (let i = 1; i < PROVISIONAL_SUPPORTER_MILESTONES.length; i += 1) {
      expect(PROVISIONAL_SUPPORTER_MILESTONES[i]!.thresholdUsdCents).toBeGreaterThan(
        PROVISIONAL_SUPPORTER_MILESTONES[i - 1]!.thresholdUsdCents,
      );
    }
  });
});
