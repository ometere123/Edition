import assert from "node:assert/strict";
import {mkdir} from "node:fs/promises";
import {chromium} from "playwright";
import {testWallet} from "../tests/support/worker.mjs";

const origin = "https://edition-markets.vercel.app";
const apiOrigin = "https://edition-api.delealufejoel.workers.dev";
const evidence = "test-results/production";
await mkdir(evidence, {recursive:true});

const browser = await chromium.launch();
try {
  const desktop = await browser.newPage({viewport:{width:1440,height:1000}});
  const mobile = await browser.newPage({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
  const pageErrors = [];
  for (const page of [desktop,mobile]) page.on("pageerror", error=>pageErrors.push(error.message));

  async function visit(page,path){
    const response=await page.goto(origin+path);
    assert.equal(response.status(),200,path);
    assert.equal(new URL(page.url()).origin,origin);
    await page.getByRole("heading",{level:1}).waitFor();
  }

  async function social(page,path){
    const canonical=new URL(await page.locator('link[rel="canonical"]').getAttribute("href"));
    assert.equal(canonical.href,new URL(path,origin).href);
    const image=new URL(await page.locator('meta[property="og:image"]').getAttribute("content"));
    assert.equal(image.origin,origin);
    const response=await page.request.get(image.href);
    assert.equal(response.status(),200);
    assert.equal(response.headers()["content-type"],"image/png");
    const png=await response.body();
    assert.deepEqual([png.readUInt32BE(16),png.readUInt32BE(20)],[1200,630]);
  }

  await visit(desktop,"/");
  await desktop.locator(".market-card").first().waitFor();
  assert.equal(await desktop.locator(".editorial-cover").evaluate(el=>getComputedStyle(el).backgroundColor),"rgb(53, 27, 49)");
  await social(desktop,"/");
  await desktop.screenshot({path:evidence+"/desktop.jpg",quality:85});
  await visit(mobile,"/");
  await mobile.locator(".market-card").first().waitFor();
  assert.ok(await mobile.evaluate(()=>document.documentElement.scrollWidth<=innerWidth));
  await mobile.screenshot({path:evidence+"/mobile.jpg",quality:85});
  const featured=new URL(await desktop.locator(".editorial-cover").getAttribute("href"),origin);
  assert.ok(featured.pathname.startsWith("/edition/"));
  await visit(mobile,featured.pathname);
  await social(mobile,featured.pathname);
  await mobile.getByRole("button",{name:/follow this edition/i}).click();
  await mobile.getByRole("navigation").getByRole("link",{name:"Following"}).click();
  await mobile.locator('a.edition-card[href="'+featured.pathname+'"]').waitFor();
  await visit(mobile,"/preview");
  for(let i=0;i<3;i++)await mobile.getByRole("button",{name:"Confirm 50%"}).first().click();
  await mobile.getByRole("button",{name:"Reveal perspectives"}).click();
  await mobile.getByRole("button",{name:"Explore 8 outcome combinations"}).click();
  assert.equal(await mobile.locator("tbody tr").count(),8);

  await visit(desktop,"/markets");
  await desktop.locator(".market-card").first().waitFor();
  const marketResponse=desktop.waitForResponse(res=>res.url().startsWith(apiOrigin+"/v1/markets?")&&res.url().includes("bitcoin"));
  await desktop.getByRole("textbox",{name:"Search markets"}).fill("bitcoin");
  await desktop.getByRole("button",{name:"Search",exact:true}).click();
  assert.equal((await marketResponse).status(),200);
  const review=desktop.getByRole("button",{name:"Review YES"}).first();
  await review.click();
  await desktop.getByText("Trading is currently unavailable.").waitFor();
  await desktop.getByRole("button",{name:"Close trade"}).click();
  await visit(desktop,"/publish");
  await desktop.getByRole("button",{name:"Add to edition"}).first().click();
  await desktop.getByRole("heading",{name:"Questions (1/5)"}).waitFor();
  await visit(desktop,"/about");

  const wallet=await testWallet();
  await desktop.exposeFunction("signEditionQaMessage",async bytes=>Array.from(await wallet.sign(Uint8Array.from(bytes))));
  await desktop.addInitScript(({address,publicKey})=>{
    const account={address,publicKey:Uint8Array.from(publicKey),chains:["solana:mainnet"],features:["solana:signMessage"]};
    const wallet={version:"1.0.0",name:"Unfunded Release Wallet",icon:"data:image/png;base64,",chains:account.chains,accounts:[account],
      features:{
        "standard:connect":{version:"1.0.0",connect:async()=>({accounts:[account]})},
        "standard:disconnect":{version:"1.0.0",disconnect:async()=>{}},
        "solana:signMessage":{version:"1.0.0",signMessage:async ({message})=>
          [{signedMessage:message,signature:Uint8Array.from(await window.signEditionQaMessage(Array.from(message)))}]},
      }};
    window.addEventListener("wallet-standard:app-ready",({detail})=>detail.register(wallet));
    window.dispatchEvent(new CustomEvent("wallet-standard:register-wallet",{detail:({register})=>register(wallet)}));
  },{address:wallet.address,publicKey:Array.from(wallet.publicKey)});

  await visit(desktop,"/portfolio");
  await desktop.getByRole("main").getByRole("button",{name:"Connect wallet"}).click();
  await desktop.getByRole("button",{name:"Unfunded Release Wallet"}).click();
  const authenticated=desktop.waitForResponse(res=>res.url()===apiOrigin+"/v1/auth/verify");
  const portfolioResponse=desktop.waitForResponse(res=>res.url().startsWith(apiOrigin+"/v1/portfolio?"));
  await desktop.getByRole("main").getByRole("button",{name:"Verify wallet"}).click();
  assert.equal((await authenticated).status(),200);
  const portfolio=await portfolioResponse;
  const balances=await portfolio.json();
  assert.equal(balances.solLamports,0);
  assert.equal(balances.usdcMicros,"0");
  await desktop.getByRole("heading",{name:"Saved theses"}).waitFor();
  await desktop.getByRole("button",{name:"Disconnect wallet"}).click();
  await desktop.getByRole("main").getByRole("button",{name:"Connect wallet"}).waitFor();
  assert.deepEqual(pageErrors,[]);
  console.log("PASS public Chromium desktop/mobile, live market search, trading gate, publish selection, following, forecast scenarios, canonical social cards, and real wallet message verification with native balances");
} finally {
  await browser.close();
}
