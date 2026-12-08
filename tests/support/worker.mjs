import {readFileSync} from "node:fs";
import {DatabaseSync} from "node:sqlite";
import {webcrypto} from "node:crypto";
import worker from "../../worker/index.mjs";
import {encode58} from "../../worker/domain.mjs";

const allowedOrigin = "http://localhost:3000";

export async function testWallet() {
  const pair = await webcrypto.subtle.generateKey("Ed25519", true, ["sign","verify"]);
  const publicKey = new Uint8Array(await webcrypto.subtle.exportKey("raw",pair.publicKey));
  return {
    address: encode58(publicKey),
    publicKey,
    sign: async message => new Uint8Array(await webcrypto.subtle.sign("Ed25519",pair.privateKey,typeof message==="string"?new TextEncoder().encode(message):message))
  };
}

export function testWorker() {
  const db = new DatabaseSync(":memory:");
  db.exec(readFileSync(new URL("../../worker/schema.sql",import.meta.url),"utf8"));
  const DB = {
    prepare(sql) {
      return {bind(...args){
        return {
          first:async()=>db.prepare(sql).get(...args)??null,
          all:async()=>({results:db.prepare(sql).all(...args)}),
          run:async()=>({meta:{changes:db.prepare(sql).run(...args).changes}})
        };
      }};
    },
    async batch(statements) {
      db.exec("BEGIN");
      try{
        const results=[];
        for(const statement of statements)results.push(await statement.run());
        db.exec("COMMIT");
        return results;
      }catch(error){db.exec("ROLLBACK");throw error;}
    }
  };
  const env = {DB, ALLOWED_ORIGINS:allowedOrigin, TRADING_ENABLED:"false"};
  const closeAt = Math.floor(Date.now()/1000)+3600;
  const markets = ["A","B"].map((letter,i)=>({
    marketId:"POLY-TEST-"+letter, eventId:"POLY-TEST-E"+letter, title:"Fixture question "+letter+"?",
    provider:"polymarket",status:"open",result:null,closeTime:closeAt,rulesPrimary:"Fixture-only resolution rules.",
    conditionId:"0x"+String(i+1).repeat(64),clobTokenIds:["1000"+i,"2000"+i],
    pricing:{buyYesPriceUsd:400000+i*100000,buyNoPriceUsd:620000-i*100000,sellYesPriceUsd:390000}
  }));
  const events = markets.map(market=>({
    eventId:market.eventId, category:"economics",metadata:{title:market.title},markets:[market],isActive:true
  }));
  const downstream = async (input,options={})=>{
    const url = new URL(input);
    if (url.origin==="https://api.mainnet-beta.solana.com") {
      const method=JSON.parse(options.body).method;
      return Response.json({jsonrpc:"2.0",id:1,result:method==="getTokenAccountsByOwner"?{value:[]}:method==="getBalance"?{value:0}:700});
    }
    if(url.origin!=="https://api.jup.ag")throw new Error("Unexpected fixture network call");
    const [,path,id]=url.pathname.replace("/prediction/v1","").split("/");
    if(path==="events"&&id==="search")return Response.json({data:events.map(event=>({...event,markets:[]})),pagination:{}});
    if(path==="events"&&!id)return Response.json({data:events,pagination:{}});
    if(path==="events")return Response.json(events.find(entry=>entry.eventId===id)??{}, {status:events.some(entry=>entry.eventId===id)?200:404});
    if(path==="markets")return Response.json(markets.find(entry=>entry.marketId===id)??{}, {status:markets.some(entry=>entry.marketId===id)?200:404});
    if(["positions","orders","history"].includes(path))return Response.json({data:[],pagination:{}});
    throw new Error("Unexpected fixture path "+path);
  };

  function handle(request) {
    const pending=[];
    const response=worker.fetch(request,env,{waitUntil(promise){pending.push(promise);}});
    return response.then(async result=>{await Promise.allSettled(pending);return result;});
  }

  async function request(path,{method="GET",origin=allowedOrigin,token,body}={}) {
    const headers = {Origin:origin};
    if(body!==undefined)headers["Content-Type"]="application/json";
    if(token)headers.Authorization="Bearer "+token;
    const req=new Request("https://edition-fixture.test"+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
    const res=await handle(req);
    return {status:res.status,headers:res.headers,data:res.status===204?null:await res.json()};
  }

  async function login(wallet) {
    const challenge = (await request("/v1/auth/challenge",{method:"POST",body:{wallet:wallet.address}})).data;
    const signature=Buffer.from(await wallet.sign(challenge.message)).toString("base64");
    const response=await request("/v1/auth/verify",{method:"POST",body:{id:challenge.id,signature}});
    if(response.status!==200)throw new Error(JSON.stringify(response.data));
    return {...response.data,challenge,signature};
  }

  return {db,env,events,markets,downstream,handle,request,login,close:()=>db.close()};
}
