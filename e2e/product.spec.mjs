import {test,expect} from "@playwright/test";
test("preview forecast, reveal, scenario lab and mobile sizing",async({page})=>{await page.setViewportSize({width:390,height:844});await page.goto("/preview");await expect(page.getByRole("heading",{name:"The match through three lenses."})).toBeVisible();await expect(page.getByRole("button",{name:"Reveal perspectives"})).toBeDisabled();for(let i=0;i<3;i++)await page.getByRole("button",{name:"Confirm 50%"}).first().click();await page.getByRole("button",{name:"Reveal perspectives"}).click();await expect(page.getByRole("heading",{name:"Turn an outlook into a plan."})).toBeVisible();await page.getByRole("button",{name:"Explore 8 outcome combinations"}).click();await expect(page.locator("tbody tr")).toHaveCount(8);await expect(page.getByText("ILLUSTRATIVE PREVIEW",{exact:false})).toBeVisible();expect(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth+1)).toBe(true);});
test("wallet picker without fake adapter",async({page})=>{await page.goto("/portfolio");await page.getByRole("button",{name:"Connect wallet"}).first().click();await expect(page.getByRole("dialog",{name:"Connect a wallet"})).toBeVisible();await expect(page.getByText("No compatible wallet detected.",{exact:false})).toBeVisible();});
test("market API failure is not presented as fake market data",async({page})=>{await page.route("**/v1/markets?*",route=>route.fulfill({status:503,contentType:"application/json",headers:{"access-control-allow-origin":"*"},body:JSON.stringify({error:{message:"Provider unavailable"}})}));await page.goto("/markets");await expect(page.locator("main .error[role=alert]")).toContainText("Provider unavailable");await expect(page.getByRole("button",{name:"Buy YES"})).toHaveCount(0);});
test("major pages render",async({page})=>{for(const path of ["/","/markets","/publish","/portfolio","/following","/about","/preview"]){await page.goto(path);await expect(page.locator("h1")).toBeVisible();}});

test("home and wallet picker pass automated accessibility checks at mobile width",async({page})=>{
  const {default:AxeBuilder}=await import("@axe-core/playwright");
  await page.setViewportSize({width:390,height:844});
  await page.goto("/");
  await expect(page.getByRole("heading",{name:"Trade your worldview."})).toBeVisible();
  const check=async()=>{
    const {violations}=await new AxeBuilder({page}).withTags(["wcag2a","wcag2aa","wcag21aa"]).analyze();
    expect(violations.map(({id,nodes})=>({id,targets:nodes.map(node=>node.target)}))).toEqual([]);
  };
  await check();
  const wallet=page.getByRole("banner").getByRole("button",{name:"Connect wallet"});
  await wallet.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeVisible();
  await check();
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(wallet).toBeFocused();
});

test("homepage publishes a canonical URL and renderable social image",async({page})=>{
  await page.goto("/");
  const canonical=new URL(await page.locator('link[rel="canonical"]').getAttribute("href"));
  expect(canonical.pathname).toBe("/");
  const image=new URL(await page.locator('meta[property="og:image"]').getAttribute("content"));
  expect(image.origin).toBe(canonical.origin);
  const response=await page.request.get(image.pathname+image.search);
  expect(response.ok()).toBeTruthy();
  expect(response.headers()["content-type"]).toBe("image/png");
  const png=await response.body();
  expect([png.readUInt32BE(16),png.readUInt32BE(20)]).toEqual([1200,630]);
});
