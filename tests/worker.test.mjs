import test from "node:test";
import assert from "node:assert/strict";
import {testWallet,testWorker} from "./support/worker.mjs";
import {encode58} from "../worker/domain.mjs";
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
  const {decode58,encode58,to64}=await import("../worker/domain.mjs");
  const {TOKEN_PROGRAM,USDC_MINT}=await import("../worker/trade-review.mjs");
  const app=testWorker();
  t.after(app.close);
  const {request,env}=app;
  const owner=await testWallet();
  env.TRADING_ENABLED="true";
  env.ALLOWED_TRADE_COUNTRIES="NZ";
  env.JUPITER_API_KEY="fixture-only";
  env.SOLANA_RPC_URL="https://mainnet.helius-rpc.com/?api-key=trade-fixture";
  const body={action:"buy",marketId:app.markets[0].marketId,isYes:true,depositAmount:5_000_000};
  const keys = [owner.address,...Array.from({length:7},(_,i)=>encode58(new Uint8Array(32).fill(20+i))),
    TOKEN_PROGRAM,"ATokenGPvbdGVxr1b2hvZbsiqW5xWH25efTNsLJA8knL","11111111111111111111111111111111","3ZZuTbwC6aJbvteyVxXUS7gtFYdf7AuXeitx6VyvjvUp"];
  const [,position,orderKey,walletToken,escrow]=keys;
  const blockhash=new Uint8Array(32).fill(7);
  const table=new Uint8Array(32).fill(31);
  const data=Buffer.from("96ed113d3bc07c34","hex");
  const message=Uint8Array.from([128,1,0,4,keys.length,...keys.flatMap(key=>Array.from(decode58(key))),...blockhash,
    1,11,13,0,0,6,7,1,2,5,3,12,4,8,9,10,data.length,...data,1,...table,0,1,0]);
  const raw=new Uint8Array(65+message.length);
  raw[0]=1;raw.set(message,65);
  const quote={
    transaction:to64(raw),
    txMeta:{blockhash:encode58(blockhash),lastValidBlockHeight:750},
    execution:{context:{type:"create_order"}},executionModel:"keeper",
    order:{isBuy:true,isYes:true,marketId:body.marketId,userPubkey:owner.address,
      positionPubkey:position,orderPubkey:orderKey,orderAtaPubkey:escrow,orderCostUsd:"4900000",estimatedTotalFeeUsd:"100000",maxBuyPriceUsd:"440000",
      contractsMicro:"11800000",payoutUsd:"11800000"}
  };
  let submissions=0,orderCalls=0;
  let height=700;
  let badDestination=false,blockhashValid=true,escrowAmount="5000000";
  const token=(owner,amount)=>({owner:TOKEN_PROGRAM,data:{parsed:{info:{owner,mint:USDC_MINT,tokenAmount:{amount}}}}});
  const accountStates=(addresses,after)=>addresses.map(address=>{
    if(address===owner.address)return {lamports:after?995_000:1_000_000};
    if(address===walletToken)return token(owner.address,after?"0":"5000000");
    if(address===escrow&&after)return token(badDestination?owner.address:orderKey,escrowAmount);
    return null;
  });
  t.mock.method(globalThis,"fetch",async (input,options)=>{
    const url=new URL(input);
    if(url.pathname.endsWith("/trading-status"))return Response.json({trading_active:true});
    if(url.pathname.endsWith("/orders")&&options.method==="POST"){orderCalls++;return Response.json(quote);}
    if(url.pathname.endsWith("/execute")&&options.method==="POST"){submissions++;throw new TypeError("Lost provider acknowledgement");}
    if(url.hostname==="mainnet.helius-rpc.com"){
      const {method,params}=JSON.parse(options.body);
      const results={
        getGenesisHash: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
        getBlockHeight:height,isBlockhashValid:{value:blockhashValid},getSignatureStatuses:{value:[null]},getFeeForMessage:{value:5000},
        getMultipleAccounts:method==="getMultipleAccounts"?{value:params[1].encoding==="base64"?
          [{owner:"AddressLookupTab1e1111111111111111111111111",data:[
            Buffer.concat([Buffer.from([1]),Buffer.alloc(55),Buffer.from(decode58(USDC_MINT))]).toString("base64"),
            "base64"
          ]}]:accountStates(params[0],false)}:null,
        simulateTransaction:method==="simulateTransaction"?{value:{err:null,accounts:accountStates(params[1].accounts.addresses,true)}}:null,
      };
      return Response.json({result:results[method]});
    }
    return app.downstream(input,options);
  });
  const session=await app.login(owner);
  const origin="http://localhost:3000";
  let sourceIp=0;
  const send=async (endpoint,payload,country="NZ",fresh=false)=>{
    const req=new Request("https://edition-fixture.test/v1/trade/"+endpoint,{
      method:"POST",headers:{Origin:origin,"Content-Type":"application/json",Authorization:"Bearer "+session.token,"CF-Connecting-IP":fresh?"198.51.100."+(++sourceIp):env.TRADING_QUOTE_ONLY==="true"?"192.0.2.2":"192.0.2.1"},body:JSON.stringify(payload)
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
  badDestination=true;
  assert.equal((await send("prepare",body)).data.error.code,"transaction_review_failed");
  badDestination=false;
  env.TRADING_ENABLED="false";
  env.TRADING_QUOTE_ONLY="true";
  env.TRADE_TEST_WALLET=owner.address;
  const {data:unsigned}=await send("prepare",body);
  assert.equal(unsigned.quoteOnly,true);
  assert.equal(unsigned.summary.inspection.destination,escrow);
  assert.equal(unsigned.transaction,undefined);
  assert.equal(unsigned.ticket,undefined);
  assert.equal((await send("execute",{})).status,403);
  env.TRADING_ENABLED="true";
  assert.equal((await send("execute",{})).status,403);
  env.TRADING_ENABLED="true";
  env.TRADING_QUOTE_ONLY="false";
  const {data:review}=await send("prepare",body);
  assert.equal(review.orderKey,orderKey);
  // Browser-originated quotes: disabled by default, then untrusted when enabled.
  const providerCalls=orderCalls;
  const clientBody={...body,providerQuote:structuredClone(quote)};
  assert.equal((await send("prepare",clientBody,"NZ",true)).data.error.code,"client_quotes_disabled");
  env.CLIENT_ORDER_QUOTES="true";
  assert.equal((await send("prepare",{...body,providerQuote:"x"},"NZ",true)).data.error.code,"quote_mismatch");
  const stranger=encode58(new Uint8Array(32).fill(99));
  const rejected=async (label,mutate,expected)=>{
    const forged=structuredClone(quote);mutate(forged);
    const result=await send("prepare",{...body,providerQuote:forged},"NZ",true);
    assert.ok(result.status>=400&&!result.data.ticket,label+" "+JSON.stringify(result.data));
    if(expected)assert.equal(result.data.error.code,expected,label);
  };
  await rejected("market",q=>{q.order.marketId="POLY-OTHER";});
  await rejected("owner",q=>{q.order.userPubkey=stranger;});
  await rejected("side",q=>{q.order.isYes=false;});
  await rejected("fee",q=>{q.order.estimatedTotalFeeUsd="100001";});
  await rejected("blockhash",q=>{q.txMeta.blockhash=encode58(new Uint8Array(32).fill(8));});
  await rejected("protected price above provider",q=>{q.order.maxBuyPriceUsd="600000";},"price_moved");
  await rejected("cost above protected price",q=>{q.order.maxBuyPriceUsd="300000";});
  await rejected("payout differs from contracts",q=>{q.order.payoutUsd="11799999";},"quote_mismatch");
  await rejected("foreign account in context",q=>{q.execution.context={type:"create_order",market:stranger};},"quote_mismatch");
  await rejected("oversized context",q=>{q.execution.context={type:"create_order",note:"x".repeat(5000)};},"quote_mismatch");
  await rejected("expiry too far ahead",q=>{q.txMeta.lastValidBlockHeight=5000;},"quote_expired");
  blockhashValid=false;
  await rejected("blockhash not valid on chain",q=>{},"quote_expired");
  blockhashValid=true;
  escrowAmount="4000000";
  await rejected("escrow credit short of spend",q=>{},"quote_mismatch");
  escrowAmount="5000000";
  badDestination=true;
  assert.equal((await send("prepare",clientBody,"NZ",true)).data.error.code,"transaction_review_failed");
  badDestination=false;
  // Executable browser quotes stay fail-closed until the instruction layout is pinned.
  const locked=await send("prepare",clientBody,"NZ",true);
  assert.equal(locked.status,409);
  assert.equal(locked.data.error.code,"layout_unverified");
  assert.equal(locked.data.ticket,undefined);
  // Owner-only unsigned review: evidence and request ID, no transaction or ticket.
  env.TRADING_ENABLED="false";env.TRADING_QUOTE_ONLY="true";env.TRADE_TEST_WALLET=owner.address;
  const direct=await send("prepare",{...clientBody,providerRequestId:"Op393Zdp1yW4y0f_AUKlQ9fWWFJgxpHosUYhJ69_S6qv5eQI0Mw1DQ=="},"NZ",true);
  assert.equal(direct.status,200);
  assert.equal(direct.data.quoteOnly,true);
  assert.equal(direct.data.transaction,undefined);
  assert.equal(direct.data.ticket,undefined);
  assert.equal(direct.data.orderKey,orderKey);
  assert.equal(direct.data.summary.providerRequestId,"Op393Zdp1yW4y0f_AUKlQ9fWWFJgxpHosUYhJ69_S6qv5eQI0Mw1DQ==");
  assert.equal(direct.data.summary.inspection.destination,escrow);
  assert.equal(direct.data.summary.inspection.accounts,undefined);
  assert.equal(direct.data.evidence.verified,false);
  assert.deepEqual([direct.data.evidence.instruction,direct.data.evidence.identity,direct.data.evidence.context],[false,false,false]);
  const diag=direct.data.evidence.diagnostic;
  assert.equal(diag.providerRequestId,"Op393Zdp1yW4y0f_AUKlQ9fWWFJgxpHosUYhJ69_S6qv5eQI0Mw1DQ==");
  assert.equal(diag.instruction.dataHex,"96ed113d3bc07c34");
  assert.equal(diag.instruction.keys.length,13);
  assert.equal(diag.market.id,body.marketId);
  assert.deepEqual(diag.market.tokenIds,["10000","20000"]);
  assert.equal(diag.quoted.contractsMicro,"11800000");
  assert.equal(JSON.stringify(diag).includes(quote.transaction),false,"diagnostic must not carry transaction bytes");
  // A later rejection must not lose the owner's diagnostic or the request ID.
  escrowAmount="4000000";
  const failed=await send("prepare",{...clientBody,providerRequestId:"Failing_Request_ID_0001=="},"NZ",true);
  assert.equal(failed.status,409);
  assert.equal(failed.data.error.details.diagnostic.providerRequestId,"Failing_Request_ID_0001==");
  assert.equal(failed.data.error.details.diagnostic.instruction.dataHex,"96ed113d3bc07c34");
  assert.equal(JSON.stringify(failed.data).includes(quote.transaction),false);
  escrowAmount="5000000";
  // Diagnostics are only for the owner's unsigned review, never executable mode.
  env.TRADING_QUOTE_ONLY="false";env.TRADING_ENABLED="true";
  escrowAmount="4000000";
  assert.equal((await send("prepare",clientBody,"NZ",true)).data.error.details,undefined);
  escrowAmount="5000000";
  env.TRADING_ENABLED="false";env.TRADING_QUOTE_ONLY="true";
  assert.equal((await send("prepare",{...clientBody,providerRequestId:"bad id!"},"NZ",true)).data.summary.providerRequestId,null);
  assert.equal((await send("prepare",clientBody,"US",true)).status,403);
  env.TRADING_ENABLED="true";env.TRADING_QUOTE_ONLY="false";delete env.TRADE_TEST_WALLET;
  assert.equal(orderCalls,providerCalls,"Worker must not call the regionally gated order endpoint for browser quotes");
  assert.equal((await send("prepare",{...body,action:"sell",positionPubkey:position,providerQuote:quote},"NZ",true)).data.ticket,undefined);
  assert.equal((await request("/v1/status",{token:session.token})).data.clientQuotes,true);
  delete env.CLIENT_ORDER_QUOTES;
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

test("Worker reads native SOL and exact USDC through the configured standard Helius RPC", async t => {
  const app = testWorker();
  t.after(app.close);
  const owner = await testWallet();
  app.env.SOLANA_RPC_URL = "https://mainnet.helius-rpc.com/?api-key=test-fixture";
  const calls = [];
  const mint = "EPjFWdd5AufqSSqeM2qN1xzybapC8G4wEGGkZwyTDt1v";
  const tokenProgram = "TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA";
  const account = (pubkey, amount) => ({
    pubkey, account: {owner: tokenProgram, data: {parsed: {info: {owner: owner.address, mint, tokenAmount: {amount, decimals: 6}}}}}
  });
  t.mock.method(globalThis, "fetch", async (input, options) => {
    const url = new URL(input);
    if (url.hostname !== "mainnet.helius-rpc.com") {
      assert.notEqual(url.hostname, "api.mainnet-beta.solana.com", "a healthy Helius binding must serve the wallet");
      return app.downstream(input, options);
    }
    assert.equal(url.searchParams.get("api-key"), "test-fixture");
    const {method, params} = JSON.parse(options.body);
    calls.push(method);
    if (method !== "getGenesisHash") assert.equal(params[0], owner.address);
    if (method === "getTokenAccountsByOwner") {
      assert.equal(params[1].mint, mint);
      assert.equal(params[2].encoding, "jsonParsed");
    }
    const results = {
      getGenesisHash: "5eykt4UsFv8P8NJdTREpY1vzqKqZKvdpKuc147dw2N9d",
      getBalance: {value: 7_650_321},
      getTokenAccountsByOwner: {value: [account("first-token-account", "2"), account("second-token-account", "1234567")]}
    };
    return Response.json({jsonrpc:"2.0", id:1, result:results[method]});
  });
  const {token} = await app.login(owner);
  assert.equal((await app.request("/v1/status?probe=rpc")).status, 401);
  const probe = (await app.request("/v1/status?probe=rpc", {token})).data;
  assert.deepEqual(probe, {bindingPresent:true, standardHelius:true, heliusMainnetVerified:true, solLamports:7_650_321, usdcMicros:"1234569"});
  const portfolio = (await app.request("/v1/portfolio", {token})).data;
  assert.deepEqual([portfolio.solLamports, portfolio.usdcMicros], [probe.solLamports, probe.usdcMicros]);
  assert.equal(calls.filter(method => method === "getGenesisHash").length, 1);
});

test("Market identity and context shape bind to provider evidence at pinned locations only",async()=>{
  const {locateMarkers,bindIdentity,bindContextSchema}=await import("../worker/quote-evidence.mjs");
  const market={id:"POLY-1",conditionId:"0x"+"ab".repeat(32),tokenIds:["258","259"]};
  const word=(n,little)=>{const b=new Uint8Array(32);let v=BigInt(n);for(let i=0;i<32;i++,v>>=8n)b[little?i:31-i]=Number(v&255n);return b;};
  const sample=new Uint8Array(120);
  sample.set(Buffer.from("ab".repeat(32),"hex"),8);
  sample.set(word("258",false),48);
  const found=locateMarkers({instruction:sample},market,true);
  assert.deepEqual(found.map(x=>[x.kind,x.offset]).sort(),[["conditionId",8],["tokenIdBE",48]]);
  assert.equal(locateMarkers({instruction:sample},market,false).some(x=>x.kind==="tokenIdBE"),false);
  // Unpinned identity never verifies.
  assert.equal(bindIdentity({instructionData:sample,accounts:{}},market,true,null),false);
  const spec={source:"instruction",offset:48,encoding:"tokenIdBE"};
  assert.equal(bindIdentity({instructionData:sample,accounts:{}},market,true,spec),true);
  assert.throws(()=>bindIdentity({instructionData:sample,accounts:{}},market,false,spec),{status:409});
  assert.throws(()=>bindIdentity({instructionData:sample,accounts:{}},{...market,tokenIds:["999","998"]},true,spec),{status:409});
  assert.throws(()=>bindIdentity({instructionData:new Uint8Array(10),accounts:{}},market,true,spec),{status:409});
  const account={source:"account",account:5,offset:2,encoding:"conditionId"};
  const owned=new Uint8Array(60);owned.set(Buffer.from("ab".repeat(32),"hex"),2);
  assert.equal(bindIdentity({instructionData:sample,accounts:{5:owned}},market,true,account),true);
  assert.throws(()=>bindIdentity({instructionData:sample,accounts:{}},market,true,account),{status:409});
  assert.equal(bindContextSchema({a:1},null),false);
  assert.equal(bindContextSchema({b:1,a:2},{keys:["a","b"]}),true);
  assert.throws(()=>bindContextSchema({a:1,extra:2},{keys:["a","b"]}),{status:409});
});

test("Browser quote evidence binds instruction arguments, economics, settlement, expiry and context",async()=>{
  const {bindInstruction,checkEconomics,checkSettlement,checkExpiry,checkContext}=await import("../worker/quote-evidence.mjs");
  const u64=n=>{const b=Buffer.alloc(8);b.writeBigUInt64LE(BigInt(n));return b;};
  const layout={length:8+1+8+8+8,fields:{isYes:{offset:8,type:"bool"},contracts:{offset:9,type:"u64"},maxPrice:{offset:17,type:"u64"},deposit:{offset:25,type:"u64"}}};
  const data=Uint8Array.from(Buffer.concat([Buffer.from("96ed113d3bc07c34","hex"),Buffer.from([1]),u64(11800000),u64(440000),u64(5000000)]));
  const expected={isYes:true,contracts:11800000,maxPrice:440000,deposit:5000000};
  assert.equal(bindInstruction(data,expected,layout).verified,true);
  for(const wrong of [{isYes:false},{contracts:11800001},{maxPrice:440001},{deposit:5000001}])
    assert.throws(()=>bindInstruction(data,{...expected,...wrong},layout),{code:"quote_mismatch"});
  assert.throws(()=>bindInstruction(data.slice(0,-1),expected,layout),{code:"quote_mismatch"});
  assert.equal(bindInstruction(data,expected,null).verified,false);
  const econ={cost:4900000,fee:100000,maxPrice:440000,contractsMicro:11800000,payout:11800000,marketPrice:400000};
  assert.doesNotThrow(()=>checkEconomics(econ));
  for(const bad of [{payout:1},{maxPrice:900000},{cost:9000000},{marketPrice:900000},{contractsMicro:0},{fee:null}])
    assert.throws(()=>checkEconomics({...econ,...bad}),{status:409});
  assert.doesNotThrow(()=>checkSettlement({spend:5000000,escrow:5000000,cost:4900000,fee:100000,amount:5000000}));
  assert.doesNotThrow(()=>checkSettlement({spend:5000000,escrow:4900000,cost:4900000,fee:100000,amount:5000000}));
  for(const bad of [{escrow:4000000},{spend:5000001},{spend:4800000,escrow:4800000},{escrow:5000001}])
    assert.throws(()=>checkSettlement({spend:5000000,escrow:5000000,cost:4900000,fee:100000,amount:5000000,...bad}),{status:409});
  assert.doesNotThrow(()=>checkExpiry({height:700,lastValid:750,blockhashValid:true}));
  for(const bad of [{blockhashValid:false},{blockhashValid:undefined},{height:750},{lastValid:1200},{height:NaN}])
    assert.throws(()=>checkExpiry({height:700,lastValid:750,blockhashValid:true,...bad}),{code:"quote_expired"});
  const known=[encode58(new Uint8Array(32).fill(1))];
  assert.doesNotThrow(()=>checkContext({type:"create_order",account:known[0],n:1},known));
  assert.throws(()=>checkContext({account:encode58(new Uint8Array(32).fill(2))},known),{status:409});
  assert.throws(()=>checkContext(null,known),{status:409});
  assert.throws(()=>checkContext({a:{b:{c:{d:{e:{f:1}}}}}},known),{status:409});
});
