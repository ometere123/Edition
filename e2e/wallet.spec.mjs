import { test, expect } from "@playwright/test";
import { testWallet } from "../tests/support/worker.mjs";

test("connected wallet publishes, locks a forecast, saves a thesis and revokes access on switch", async ({
  page,
}) => {
  const author = await testWallet(),
    reader = await testWallet();
  const wallets = [author, reader];
  await page.route("**/v1/**", async (route) => {
    const original = new URL(route.request().url());
    const response = await route.fetch({
      url: "http://127.0.0.1:3002" + original.pathname + original.search,
      headers: {
        ...route.request().headers(),
        origin: "http://localhost:3000",
      },
    });
    await route.fulfill({ response });
  });
  await page.exposeBinding("fixtureSign", async (_, index, bytes) =>
    Array.from(await wallets[index].sign(Uint8Array.from(bytes))),
  );
  await page.addInitScript(
    (accounts) => {
      const current = accounts.map((account) => ({
        ...account,
        publicKey: Uint8Array.from(account.publicKey),
        chains: ["solana:mainnet"],
        features: ["solana:signMessage"],
      }));
      let index = 0,
        connected = false,
        deny = true;
      const listeners = new Set();
      const wallet = {
        version: "1.0.0",
        name: "Browser Test Wallet",
        icon: "data:image/png;base64,",
        chains: ["solana:mainnet"],
        get accounts() {
          return connected ? [current[index]] : [];
        },
        features: {
          "standard:connect": {
            version: "1.0.0",
            connect: async () => {
              connected = true;
              return { accounts: [current[index]] };
            },
          },
          "standard:disconnect": {
            version: "1.0.0",
            disconnect: async () => {
              connected = false;
            },
          },
          "standard:events": {
            version: "1.0.0",
            on: (_, callback) => {
              listeners.add(callback);
              return () => listeners.delete(callback);
            },
          },
          "solana:signMessage": {
            version: "1.0.0",
            signMessage: async ({ message }) => {
              if (deny) {
                deny = false;
                throw new Error("Fixture declined signature");
              }
              return [
                {
                  signedMessage: message,
                  signature: Uint8Array.from(
                    await window.fixtureSign(index, Array.from(message)),
                  ),
                },
              ];
            },
          },
        },
      };
      window.addEventListener("wallet-standard:app-ready", ({ detail }) =>
        detail.register(wallet),
      );
      window.dispatchEvent(
        new CustomEvent("wallet-standard:register-wallet", {
          detail: ({ register }) => register(wallet),
        }),
      );
      window.switchFixtureWallet = () => {
        index = 1;
        for (const listener of listeners)
          listener({ accounts: [current[index]] });
      };
    },
    wallets.map((wallet) => ({
      address: wallet.address,
      publicKey: Array.from(wallet.publicKey),
    })),
  );
  await page.goto("/publish");
  await page.getByRole("button", { name: "Add to edition" }).first().click();
  await page.getByRole("button", { name: "Add to edition" }).first().click();
  await page
    .getByLabel("Headline")
    .fill("A forecast journey through the browser");
  await page
    .getByLabel("The thesis and context")
    .fill("A labeled test-only publication that exercises the production UI.");
  await page
    .locator("main")
    .getByRole("button", { name: "Connect wallet" })
    .click();
  await page.getByRole("button", { name: "Browser Test Wallet" }).click();
  await page
    .locator("main")
    .getByRole("button", { name: "Verify wallet" })
    .click();
  await expect(page.locator("main").getByRole("alert")).toContainText(
    "Fixture declined signature",
  );
  await page
    .locator("main")
    .getByRole("button", { name: "Verify wallet" })
    .click();
  await page.getByRole("button", { name: "Publish immutable edition" }).click();
  await expect(
    page.getByRole("heading", {
      name: "A forecast journey through the browser",
    }),
  ).toBeVisible();
  const og = await page.request.get(
    new URL(page.url()).pathname + "/opengraph-image",
  );
  expect(og.ok()).toBeTruthy();
  expect(og.headers()["content-type"]).toBe("image/png");
  const png = await og.body();
  expect([png.readUInt32BE(16), png.readUInt32BE(20)]).toEqual([1200, 630]);
  await page.evaluate(() => window.switchFixtureWallet());
  await expect(
    page.locator("main").getByRole("button", { name: "Connect wallet" }),
  ).toBeVisible();
  await page
    .locator("main")
    .getByRole("button", { name: "Connect wallet" })
    .click();
  await page.getByRole("button", { name: "Browser Test Wallet" }).click();
  await page
    .locator("main")
    .getByRole("button", { name: "Verify wallet" })
    .click();
  await page.getByRole("button", { name: "Confirm 50%" }).first().click();
  await page.getByRole("button", { name: "Confirm 50%" }).first().click();
  await page.getByRole("button", { name: "Lock forecast and reveal" }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "recorded and locked" }),
  ).toBeVisible();
  await page.getByLabel("Scenario budget").fill("27.50");
  await page.getByRole("button", { name: "Save thesis", exact: true }).click();
  await expect(
    page.getByRole("status").filter({ hasText: "Thesis saved" }),
  ).toBeVisible();
  await page
    .getByRole("navigation")
    .getByRole("link", { name: "Portfolio" })
    .click();
  await expect(page.getByText("$27.50 planned")).toBeVisible();
  await page.getByRole("button", { name: "Disconnect wallet" }).click();
  await expect(page.getByText("$27.50 planned")).toHaveCount(0);
});
