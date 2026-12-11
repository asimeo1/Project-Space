import { describe, expect, it } from "vitest";
import {
  buildCryptoPaymentUri,
  CryptoPaymentAdapterService,
} from "./crypto/crypto-payment.adapter.js";
import {
  assertWatchOnlyDescriptorSafe,
  FinancialSecretBox,
  redactFinancialPayload,
} from "./payment-security-redaction.js";
import {
  PayPalPaymentAdapter,
  signPayPalWebhookPayload,
  signStripeWebhookPayload,
  StripePaymentAdapter,
} from "./providers/fiat-providers.adapter.js";

describe("Phase 10 payment security, adapters & machine-readable QR unit tests", () => {
  it("redacts sensitive keys, webhook secrets, authorization headers & raw private keys", () => {
    const raw = {
      invoiceRef: "INV-1234",
      webhookSecret: "whsec_super_secret",
      accessToken: "oauth_token_xyz",
      nested: {
        authorization: "Bearer sk_live_123456",
        xprv: "xprv9s21ZrQH143K3QTDL4LXw2F7HEK3wJUD2nW2nRk4stbPy6cq3jPPqjiChkVvvNKmPGJxWUtg6LnF5kejMRNNU3TGtRBeJgk33yuGBxrMPHi",
        safeCount: 3,
      },
    };
    const cleaned = redactFinancialPayload(raw) as Record<string, unknown>;
    expect(cleaned.invoiceRef).toBe("INV-1234");
    expect(cleaned.webhookSecret).toBe("[REDACTED]");
    expect(cleaned.accessToken).toBe("[REDACTED]");
    const nested = cleaned.nested as Record<string, unknown>;
    expect(nested.authorization).toBe("[REDACTED]");
    expect(nested.xprv).toBe("[REDACTED]");
    expect(nested.safeCount).toBe(3);
  });

  it("rejects private keys & mnemonics in watch-only descriptors", () => {
    expect(() =>
      assertWatchOnlyDescriptorSafe(
        "abandon ability able about above absent absorb abstract absurd abuse access accident",
      ),
    ).toThrow(/Private key or seed material is strictly forbidden/);
    expect(() =>
      assertWatchOnlyDescriptorSafe("tb1qw508d6qejxtdg4y5r3zarvary0c5xw7kxpjzsx"),
    ).not.toThrow();
  });

  it("encrypts/decrypts secrets with AES-256-GCM + AAD and fails closed in production without key", () => {
    const localBox = new FinancialSecretBox("local", "FINANCE_DESCRIPTOR_ENCRYPTION_KEY");
    const sealed = localBox.encrypt("watch_only_tpub_value", "btc:testnet");
    expect(sealed.ciphertext).not.toContain("watch_only_tpub_value");
    expect(localBox.decrypt(sealed.ciphertext, "btc:testnet")).toBe("watch_only_tpub_value");

    // Wrong AAD must fail decryption
    expect(() => localBox.decrypt(sealed.ciphertext, "eth:sepolia")).toThrow();

    const prodBox = new FinancialSecretBox("production", "DISCORD_TOKEN_ENCRYPTION_KEY", {});
    expect(() => prodBox.encrypt("secret", "aad")).toThrow(/unconfigured in APP_ENV=production/);
  });

  it("verifies Stripe HMAC-SHA256 signatures, rejects tampered/replayed events & fails closed in production", async () => {
    const localStripe = new StripePaymentAdapter("local", "http://127.0.0.1:3000");
    const secret = localStripe.getLocalWebhookSecretForTesting()!;
    const rawBody = JSON.stringify({
      id: "evt_unit_1",
      type: "checkout.session.completed",
      livemode: false,
      data: {
        object: {
          id: "cs_test_unit_1",
          payment_status: "paid",
          currency: "usd",
          amount_total: 500,
          metadata: { invoicePublicRef: "INV-UNIT-001" },
        },
      },
    });
    const sigHeader = signStripeWebhookPayload(rawBody, secret);

    const verified = localStripe.verifyAndParseWebhook({
      rawBody,
      headers: { "stripe-signature": sigHeader },
    });
    expect(verified.signatureVerified).toBe(true);
    expect(verified.invoicePublicRef).toBe("INV-UNIT-001");
    expect(verified.amountMinor).toBe(500);

    // Tampered body must fail HMAC verification
    const tampered = localStripe.verifyAndParseWebhook({
      rawBody: rawBody.replace("500", "999999"),
      headers: { "stripe-signature": sigHeader },
    });
    expect(tampered.signatureVerified).toBe(false);

    // Stale replay (>5m) must fail verification
    const staleSig = signStripeWebhookPayload(rawBody, secret, Math.floor(Date.now() / 1000) - 900);
    const stale = localStripe.verifyAndParseWebhook({
      rawBody,
      headers: { "stripe-signature": staleSig },
    });
    expect(stale.signatureVerified).toBe(false);

    // Production adapter without live configuration MUST fail closed with 503
    const prodStripe = new StripePaymentAdapter("production", "https://example.invalid", {});
    await expect(
      prodStripe.createHostedCheckout({
        invoiceId: "00000000-0000-4000-8000-000000000001",
        invoicePublicRef: "INV-PROD-1",
        productKey: "project_space_pro",
        productDisplayName: "Project Space Pro",
        amountMinor: 500,
        currency: "USD",
        idempotencyKey: "idem-prod-1",
        successReturnUrl: "https://example.invalid/checkout/INV-PROD-1?return=success",
        cancelReturnUrl: "https://example.invalid/checkout/INV-PROD-1?return=cancel",
      }),
    ).rejects.toMatchObject({ statusCode: 503 });
  });

  it("verifies PayPal signatures & fails closed in production without live credentials", async () => {
    const localPayPal = new PayPalPaymentAdapter("local", "http://127.0.0.1:3000");
    const secret = localPayPal.getLocalWebhookSecretForTesting()!;
    const rawBody = JSON.stringify({
      id: "WH-PP-UNIT-1",
      event_type: "PAYMENT.CAPTURE.COMPLETED",
      resource: {
        id: "CAP-UNIT-1",
        status: "COMPLETED",
        custom_id: "INV-PP-001",
        amount: { currency_code: "USD", value: "25.00" },
      },
    });
    const headers = signPayPalWebhookPayload(rawBody, secret, "tx-pp-unit-1");
    const verified = localPayPal.verifyAndParseWebhook({ rawBody, headers });
    expect(verified.signatureVerified).toBe(true);
    expect(verified.amountMinor).toBe(2500);

    const prodPayPal = new PayPalPaymentAdapter("production", "https://example.invalid", {});
    await expect(
      prodPayPal.captureOrder({
        orderId: "PP-ORDER-PROD",
        invoicePublicRef: "INV-PP-PROD",
        expectedAmountMinor: 500,
        expectedCurrency: "USD",
        idempotencyKey: "idem-pp-prod-1",
      }),
    ).rejects.toMatchObject({ statusCode: 503 });
  });

  it("generates real machine-readable PNG & SVG QR codes for BTC, LTC, ETH & SOL payment URIs", async () => {
    const cases = [
      {
        asset: "BTC" as const,
        network: "bitcoin_testnet",
        address: "tb1qps000000000000000000000000000000000001",
        atomic: 10_000n,
        expectedPrefix: "bitcoin:tb1qps000000000000000000000000000000000001?amount=0.0001",
      },
      {
        asset: "LTC" as const,
        network: "litecoin_testnet",
        address: "tltc1qps00000000000000000000000000000000001",
        atomic: 500_000n,
        expectedPrefix: "litecoin:tltc1qps00000000000000000000000000000000001?amount=0.005",
      },
      {
        asset: "ETH" as const,
        network: "ethereum_sepolia",
        address: "0x1111111111111111111111111111111111111111",
        atomic: 2_000_000_000_000_000n,
        expectedPrefix: "ethereum:0x1111111111111111111111111111111111111111",
      },
      {
        asset: "SOL" as const,
        network: "solana_devnet",
        address: "So11111111111111111111111111111111111111112",
        atomic: 200_000_000n,
        referenceKey: "SolRef111111111111111111111111111111111111",
        expectedPrefix: "solana:So11111111111111111111111111111111111111112?amount=0.2",
      },
    ];

    const cryptoAdapter = new CryptoPaymentAdapterService(null as never, "local");
    for (const c of cases) {
      const uri = buildCryptoPaymentUri({
        asset: c.asset,
        network: c.network,
        address: c.address,
        atomicAmount: c.atomic,
        invoicePublicRef: "INV-QR-TEST",
        referenceKey: c.referenceKey,
      });
      expect(uri).toContain(c.expectedPrefix);

      const qr = await cryptoAdapter.generatePaymentQr(uri);
      expect(qr.pngDataUrl.startsWith("data:image/png;base64,")).toBe(true);
      expect(qr.svgMarkup).toContain("<svg");
      expect(qr.svgMarkup).toContain("<path");

      // Verify genuine PNG magic bytes (`89 50 4E 47 0D 0A 1A 0A`) and non-trivial bitmap payload
      expect(
        qr.pngBuffer.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])),
      ).toBe(true);
      expect(qr.pngBuffer.length).toBeGreaterThan(250);
    }
  });
});
