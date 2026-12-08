import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
import {encode58} from "../worker/domain.mjs";

const base=(process.env.EDITION_API||"https://edition-api.delealufejoel.workers.dev").replace(/\/$/,"");
const origin=process.env.EDITION_ORIGIN||"http://localhost:3000";
const write=process.argv.includes("--verify-write");
const editorial=process.argv.includes("--publish-editorial");
assert.ok(!write||!editorial,"Choose one publishing mode.");

async function request(path,{method="GET",body,token,requestOrigin=origin,expected=200}={}){
  const response=await fetch(base+path,{method,headers:{
    Origin:requestOrigin,...(body?{"Content-Type":"application/json"}:{}),...(token?{Authorization:"Bearer "+token}:{})
  },body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(25000)});
  const data=await response.json().catch(()=>null);
  assert.equal(response.status,expected,`${method} ${path}: HTTP ${response.status}, expected ${expected} (${data?.error?.code??"no JSON error"})`);
  return {data,headers:response.headers};
}

async function login() {
  const key=await webcrypto.subtle.generateKey("Ed25519",true,["sign","verify"]);
  const wallet=encode58(new Uint8Array(await webcrypto.subtle.exportKey("raw",key.publicKey)));
  const challenge=(await request("/v1/auth/challenge",{method:"POST",body:{wallet}})).data;
  assert.ok(challenge.message.includes(wallet) && challenge.message.includes(origin));
  await request("/v1/auth/verify",{method:"POST",body:{id:challenge.id,signature:Buffer.alloc(64).toString("base64")},expected:401});
  const signature=Buffer.from(await webcrypto.subtle.sign("Ed25519",key.privateKey,new TextEncoder().encode(challenge.message))).toString("base64");
  const session=(await request("/v1/auth/verify",{method:"POST",body:{id:challenge.id,signature}})).data;
  assert.equal(session.wallet,wallet);
  assert.match(session.token,/^[a-f0-9]{64}$/);
  await request("/v1/auth/verify",{method:"POST",body:{id:challenge.id,signature},expected:401});
  return session;
}

const logout=session=>request("/v1/auth/logout",{method:"POST",token:session.token,body:{}});
const health=(await request("/v1/health")).data;
assert.equal(health.database,true);
assert.equal(health.network,"mainnet-beta");
assert.equal(health.tradingEnabled,false);
console.log("PASS deployed Worker, D1, Solana mainnet configuration and disabled trading");
assert.equal((await request("/v1/editions")).headers.get("Access-Control-Allow-Origin"),origin);
await request("/v1/editions",{requestOrigin:"https://invalid.example",expected:403});
await request("/v1/receipts",{expected:401});
console.log("PASS exact-origin CORS and anonymous private-route refusal");

const listing=(await request("/v1/markets?category=all")).data;
assert.ok(listing.markets.length>1);
const first=listing.markets[0];
const market=(await request("/v1/market/"+first.id)).data;
assert.equal(market.id,first.id);
assert.ok(market.rules.length>0&&Number.isSafeInteger(market.fetchedAt));
console.log("PASS Jupiter live discovery and detail",listing.markets.length);

const author=await login();
let reader;
try{
  assert.deepEqual((await request("/v1/receipts",{token:author.token})).data.receipts,[]);
  await request("/v1/editions/00000000000000000000000000000000/mine",{token:author.token,expected:404});
  const portfolio=(await request("/v1/portfolio",{token:author.token})).data;
  assert.deepEqual(portfolio.positions,[]);
  assert.deepEqual(portfolio.orders,[]);
  assert.ok(portfolio.solLamports===null||portfolio.solLamports===0);
  assert.ok(portfolio.usdcMicros===null||portfolio.usdcMicros==="0");
  console.log(portfolio.solLamports===null?"PARTIAL: native SOL RPC returned no usable response":"PASS native SOL read");
  console.log(portfolio.usdcMicros===null?"PARTIAL: native USDC RPC returned no usable response":"PASS native USDC read");
  if(process.argv.includes("--probe-rpc")){
    const probe=(await request("/v1/status?probe=rpc",{token:author.token})).data;
    console.log("Worker Helius diagnostic:",JSON.stringify(probe));
    if(process.argv.includes("--require-balances")){
      assert.equal(probe.heliusMainnetVerified,true);
      assert.equal(probe.solLamports,0);
      assert.equal(probe.usdcMicros,"0");
    }
  }
  if(process.argv.includes("--probe-provider")){
    const probe=(await request("/v1/status?probe=provider",{token:author.token})).data;
    console.log("Jupiter authenticated readiness:",probe.providerAccess);
  }
  if(process.argv.includes("--require-balances")){
    assert.equal(portfolio.solLamports,0);
    assert.equal(portfolio.usdcMicros,"0");
  }
  await request("/v1/trade/prepare",{method:"POST",token:author.token,body:{action:"buy"},expected:403});
  console.log("PASS signed session, replay rejection, live Jupiter wallet reads, missing-edition recovery and trade gate");

  if(write||editorial){
    const items=editorial?[
      {marketId:"POLY-6971954",probability:46,side:"yes",weight:60,note:"The 0.2% outcome is a narrow monthly reading. I give it a plurality of the probability without assuming the release lands at that exact rounded figure."},
      {marketId:"POLY-3215013",probability:36,side:"no",weight:40,note:"A 25-basis-point hike in January takes more than an isolated inflation print. I expect the committee to look for persistence across releases."}
    ]:listing.markets.filter(item=>item.tradable&&item.prices.yes!=null&&item.closeAt>Date.now()+3600000).slice(0,2).map((item,i)=>({
      marketId:item.id,probability:i?33:67,side:"yes",weight:50
    }));
    assert.equal(items.length,2);
    const published=(await request("/v1/editions",{method:"POST",token:author.token,expected:201,body:{
      category:editorial?"economics":first.category,questions:items,
      title:editorial?"One print, two decisions.":"Production verification record",
      deck:editorial?"Edition editorial asks how much one inflation print should change the outlook for January. Forecast a specific U.S. core CPI reading and a Fed decision, then explore what the two contracts say together.":"This temporary QA record verifies publication and forecast persistence with actual Jupiter markets.",
      sources:editorial?[
        {label:"BLS consumer price index",url:"https://www.bls.gov/cpi/"},
        {label:"Federal Reserve FOMC calendars",url:"https://www.federalreserve.gov/monetarypolicy/fomccalendars.htm"}
      ]:[]
    }})).data;
    console.log(editorial?"PUBLISHED EDITORIAL":"TEMPORARY QA EDITION",published.id);
    const path="/v1/editions/"+published.id;
    const detail=(await request(path)).data;
    assert.equal(detail.title,published.title);
    assert.deepEqual(detail.questions.map(question=>question.probability),items.map(item=>item.probability));
    assert.ok(detail.questions.every(question=>question.entryPrices.yes!=null&&question.observedAt));
    console.log("PASS live publication, immutable author calls and public retrieval");
    if(write){
      reader=await login();
      const answers=[62,31];
      const submission={method:"POST",token:reader.token,body:{answers}};
      await request(path+"/forecasts",{...submission,expected:201});
      await request(path+"/forecasts",{...submission,expected:409});
      assert.deepEqual((await request(path+"/mine",{token:reader.token})).data.forecast.answers,answers);
      assert.equal((await request(path+"/mine",{token:author.token})).data.forecast,null);
      assert.equal((await request(path+"/leaderboard")).data.participantCount,1);
      const planPath="/v1/theses/"+published.id;
      const draft={method:"POST",token:reader.token,body:{version:0,budgetMicros:27_500_001,legs:items}};
      const saved=(await request(planPath,draft)).data.thesis;
      assert.equal(saved.legs.reduce((sum,leg)=>sum+leg.allocationMicros,0),27_500_001);
      await request(planPath,{...draft,expected:409});
      assert.equal((await request(planPath,{token:author.token})).data.thesis,null);
      assert.equal((await request(planPath,{token:reader.token})).data.thesis.version,1);
      assert.equal((await request("/v1/theses",{token:reader.token})).data.theses[0].editionId,published.id);
      assert.deepEqual((await request(planPath+"/performance",{token:reader.token})).data,{orders:[],incomplete:false});
      console.log("PASS two-wallet forecast lock and replay, leaderboard, private thesis persistence and version conflict");
    }
  }
}finally{
  if(reader)await logout(reader);
  await logout(author);
}
await request("/v1/receipts",{token:author.token,expected:401});
console.log("PASS session revoked; no funds used, no trades submitted");
