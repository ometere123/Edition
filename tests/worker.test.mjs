import test from "node:test";
import assert from "node:assert/strict";
import {testWallet,testWorker} from "./support/worker.mjs";
import {feeAdjustedBreakeven,linkedFill} from "../worker/theses.mjs";

test("Worker integrates wallet auth, Jupiter schemas, SQLite persistence and forecast scoring", async t=>{
  const app=testWorker();
  t.after(app.close);
  t.mock.method(globalThis,"fetch",app.downstream);
  const {request}=app;
  const owner=await testWallet(), reader=await testWallet();
  assert.equal((await request("/v1/editions",{origin:"https://invalid.example"})).status,403);
  assert.equal((await request("/v1/theses")).status,401);
  assert.equal((await request("/v1/auth/challenge",{method:"OPTIONS"})).status,204);
  const [author,participant]=await Promise.all([app.login(owner),app.login(reader)]);
  assert.equal((await request("/v1/auth/verify",{method:"POST",body:{id:author.challenge.id,signature:author.signature}})).status,401);
  const market=(await request("/v1/market/POLY-TEST-A")).data;
  assert.equal(market.prices.yes,400000);
  assert.equal((await request("/v1/markets?q=fixture")).data.markets.length,2);
  const questions=app.markets.map(({marketId},i)=>({marketId,probability:i?20:70,side:i?"no":"yes",weight:50}));
  const publication={method:"POST",token:author.token,body:{title:"A real backend fixture",deck:"An integration-test thesis with explicitly fictional questions.",category:"economics",questions,sources:[]}};
  const outcome=await request("/v1/editions",publication);
  assert.equal(outcome.status,201);
  const id=outcome.data.id;
  const immutable=outcome.data.questions[0].entryPrices.yes;
  app.markets[0].pricing.buyYesPriceUsd=555000;
  const detail=(await request("/v1/editions/"+id)).data;
  assert.equal(detail.questions[0].entryPrices.yes,immutable);
  assert.equal(detail.questions[0].live.prices.yes,555000);
  const responses=await Promise.all(Array.from({length:2},()=>request("/v1/editions/"+id+"/forecasts",{method:"POST",token:participant.token,body:{answers:[80,10]}})));
  assert.deepEqual(responses.map(result=>result.status).sort(),[201,409]);
  const record=(await request("/v1/editions/"+id+"/mine",{token:participant.token})).data.forecast;
  assert.deepEqual(record.answers,[80,10]);
  assert.ok(record.created>0);
  assert.equal((await request("/v1/editions/"+id+"/mine",{token:author.token})).data.forecast,null);
  app.markets[0].status="closed";
  app.markets[0].result="yes";
  const leaderboard=(await request("/v1/editions/"+id+"/leaderboard")).data;
  assert.equal(leaderboard.entries[0].score,0.04);
  assert.equal(leaderboard.authorScore,0.09);
  assert.equal(leaderboard.resolvedCount,1);
  assert.equal((await request("/v1/editions/"+id+"/forecasts",{method:"POST",token:author.token,body:{answers:[50,50]}})).status,409);
  const path="/v1/theses/"+id;
  const thesis={method:"POST",token:participant.token,body:{budgetMicros:20_000_001,version:0,legs:questions}};
  const saved=(await request(path,thesis)).data.thesis;
  assert.equal(saved.version,1);
  assert.deepEqual(saved.legs.map(leg=>leg.allocationMicros),[10_000_000,10_000_001]);
  assert.equal((await request(path,thesis)).status,409);
  assert.equal((await request(path,{token:author.token})).data.thesis,null);
  thesis.body.version=1;
  assert.equal((await request(path,thesis)).data.thesis.version,2);
  assert.equal((await request("/v1/theses",{token:participant.token})).data.theses[0].editionId,id);
  assert.deepEqual((await request(path+"/performance",{token:participant.token})).data,{orders:[],incomplete:false});
  assert.equal((await request("/v1/trade/prepare",{method:"POST",token:participant.token,body:{action:"buy"}})).status,403);
  assert.equal((await request("/v1/auth/logout",{method:"POST",token:participant.token,body:{}})).status,200);
  assert.equal((await request(path,{token:participant.token})).status,401);
  const reconnect=await app.login(reader);
  assert.equal((await request(path,{token:reconnect.token})).data.thesis.version,2);
});

test("Fill mapping requires exact identity and verified fractional units; duplicate events stay unresolved",()=>{
  const quote=JSON.stringify({marketId:"POLY-TEST-A",positionPubkey:"position",isYes:true,maxPrice:450000,depositAmount:5_000_000});
  const fill={eventType:"order_filled",orderPubkey:"order",ownerPubkey:"wallet",positionPubkey:"position",marketId:"POLY-TEST-A",
    isBuy:true,isYes:true,signature:"1".repeat(88),filledContractsMicro:"5000000",contractsMicro:"5100000",avgFillPriceUsd:"400000",totalCostUsd:"2000000",feeUsd:"20000"};
  const ticket={quote,order_key:"order"};
  assert.equal(linkedFill([fill],ticket,"different").state,"unverified");
  assert.equal(linkedFill([{...fill,marketId:"different"}],ticket,"wallet").state,"unverified");
  assert.equal(linkedFill([{...fill,orderPubkey:"different"}],ticket,"wallet").state,"awaiting_fill");
  assert.equal(linkedFill([{...fill,avgFillPriceUsd:"460000"}],ticket,"wallet").state,"unverified");
  assert.equal(linkedFill([fill,fill],ticket,"wallet").state,"ambiguous");
  assert.equal(linkedFill([{...fill,eventType:"order_failed"}],ticket,"wallet").state,"order_failed");
  assert.equal(linkedFill([fill],ticket,"wallet").partial,true);
  assert.equal(feeAdjustedBreakeven({cost:2_000_000,fee:20_000,payout:5_000_000}),.404);
  assert.equal(feeAdjustedBreakeven({cost:2_000_000,fee:null,payout:5_000_000}),null);
});

test("Trading fixture enforces funding bounds, signer, eligibility, expiry, and single submission under uncertainty", async t=>{
  const {encode58,to64}=await import("../worker/domain.mjs");
  const app=testWorker();
  t.after(app.close);
  const {request,env}=app;
  const owner=await testWallet();
  env.TRADING_ENABLED="true";
  env.ALLOWED_TRADE_COUNTRIES="NZ";
  env.JUPITER_API_KEY="fixture-only";
  const orderKey=(await testWallet()).address;
  const position=(await testWallet()).address;
  const body={action:"buy",marketId:app.markets[0].marketId,isYes:true,depositAmount:5_000_000};
  const message=new Uint8Array(3+1+32+32+1);
  message.set([1,0,0,1]);
  message.set(owner.publicKey,4);
  message.set(new Uint8Array(32).fill(7),36);
  const raw=new Uint8Array(65+message.length);
  raw[0]=1;raw.set(message,65);
  const quote={
    transaction:to64(raw),
    txMeta:{blockhash:encode58(message.slice(36,68)),lastValidBlockHeight:750},
    execution:{context:{type:"create_order"}},executionModel:"keeper",
    order:{isBuy:true,isYes:true,marketId:body.marketId,userPubkey:owner.address,
      positionPubkey:position,orderPubkey:orderKey,orderCostUsd:"4900000",estimatedTotalFeeUsd:"100000",maxBuyPriceUsd:"510000",
      contractsMicro:"9500000",payoutUsd:"9500000"}
  };
  let submissions=0;
  let height=700;
  t.mock.method(globalThis,"fetch",async (input,options)=>{
    const url=new URL(input);
    if(url.pathname.endsWith("/trading-status"))return Response.json({trading_active:true});
    if(url.pathname.endsWith("/orders")&&options.method==="POST")return Response.json(quote);
    if(url.pathname.endsWith("/execute")&&options.method==="POST"){submissions++;throw new TypeError("Lost provider acknowledgement");}
    if(url.origin==="https://api.mainnet-beta.solana.com"&&JSON.parse(options.body).method==="getBlockHeight")return Response.json({result:height});
    return app.downstream(input,options);
  });
  const session=await app.login(owner);
  const origin="http://localhost:3000";
  const send=async (endpoint,payload,country="NZ")=>{
    const req=new Request("https://edition-fixture.test/v1/trade/"+endpoint,{
      method:"POST",headers:{Origin:origin,"Content-Type":"application/json",Authorization:"Bearer "+session.token},body:JSON.stringify(payload)
    });
    Object.defineProperty(req,"cf",{value:{country}});
    const response=await app.handle(req);
    return {status:response.status,data:await response.json()};
  };
  assert.equal((await send("prepare",body,"US")).status,403);
  assert.equal((await send("prepare",{...body,depositAmount:4_999_999})).status,400);
  assert.equal((await send("prepare",{...body,isYes:false})).status,502);
  quote.order.estimatedTotalFeeUsd="100001";
  assert.equal((await send("prepare",body)).status,409);
  quote.order.estimatedTotalFeeUsd="100000";
  const {data:review}=await send("prepare",body);
  assert.equal(review.orderKey,orderKey);
  const signed=raw.slice();
  signed.set(await owner.sign(message),1);
  const payload={ticket:review.ticket,signedTransaction:to64(signed),accepted:true};
  assert.equal((await send("execute",{...payload,accepted:false})).status,400);
  assert.equal((await send("execute",{...payload,signedTransaction:to64(raw)})).status,403);
  height=751;
  assert.equal((await send("execute",payload)).data.error.code,"quote_expired");
  height=700;
  const attempts=await Promise.all([send("execute",payload),send("execute",payload)]);
  assert.deepEqual(attempts.map(result=>result.status).sort(),[409,502]);
  assert.equal(submissions,1);
  const [receipt]=(await request("/v1/receipts",{token:session.token})).data.receipts;
  assert.equal(receipt.state,"unknown");
  assert.equal(receipt.signature,encode58(signed.slice(1,65)));
  assert.equal(receipt.chainState,"unverified");
});

test("reconciled P&L requires an isolated position and confirmed exit evidence",async()=>{
  const {reconcilePositions}=await import("../worker/theses.mjs");
  const common={ownerPubkey:"wallet",positionPubkey:"position",marketId:"POLY-TEST-A",isYes:true};
  const buy={...common,eventType:"order_filled",orderPubkey:"buy",isBuy:true};
  const order={marketId:common.marketId,orderKey:"buy",fill:{
    state:"confirmed_fill",contracts:5_000_000,notional:2_000_000,fee:20_000,isYes:true,positionPubkey:"position"
  }};
  const position={...common,pubkey:"position",contractsMicro:"5000000",totalCostUsd:"2000000",valueUsd:"2500000"};
  const args={orders:[order],events:[buy],positions:[position],confirmed:new Set(),wallet:"wallet",historyComplete:true};
  assert.equal(reconcilePositions(args)[0].unrealized,480000);
  assert.equal(reconcilePositions({...args,events:[buy,{...buy,orderPubkey:"mixed"}]})[0].state,"mixed_position");
  assert.equal(reconcilePositions({...args,positions:[{...position,contractsMicro:"5000001"}]})[0].state,"unreconciled");
  assert.equal(reconcilePositions({...args,historyComplete:false})[0].state,"unreconciled");
  const sell={...common,id:7,eventType:"order_filled",orderPubkey:"sell",isBuy:false,signature:"sell-signature",
    filledContractsMicro:"5000000",netProceedsUsd:"3200000"};
  assert.equal(reconcilePositions({...args,events:[buy,sell],positions:[]})[0].state,"unreconciled");
  assert.equal(reconcilePositions({...args,events:[buy,sell],positions:[],confirmed:new Set([sell.signature])})[0].realized,1_180_000);
});
