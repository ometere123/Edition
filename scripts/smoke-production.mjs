import assert from "node:assert/strict";
import {webcrypto} from "node:crypto";
const BASE=(process.env.EDITION_API||"https://edition-api.delealufejoel.workers.dev").replace(/\/$/,"");
const origin=process.env.EDITION_ORIGIN||"http://localhost:3000";
const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
function base58(bytes){let n=0n;for(const b of bytes)n=n*256n+BigInt(b);let s="";while(n){s=alphabet[Number(n%58n)]+s;n/=58n;}for(const b of bytes){if(b!==0)break;s="1"+s;}return s;}
async function request(path,{method="GET",body,token,requestOrigin=origin,expected=200}={}){
  const r=await fetch(BASE+path,{method,headers:{Origin:requestOrigin,...(body?{"Content-Type":"application/json"}:{}),...(token?{Authorization:"Bearer "+token}:{})},body:body?JSON.stringify(body):undefined,signal:AbortSignal.timeout(20000)});
  const text=await r.text();let data;try{data=JSON.parse(text)}catch{data=null;}
  assert.equal(r.status,expected,method+" "+path+" returned "+r.status+"; expected "+expected+" ("+(data?.error?.code||"")+")");return {data,headers:r.headers};
}
const health=await request("/v1/health");assert.equal(health.data.database,true);assert.equal(health.data.network,"mainnet-beta");console.log("PASS deployed Worker + D1 health");
assert.equal((await request("/v1/editions")).headers.get("Access-Control-Allow-Origin"),origin);await request("/v1/editions",{requestOrigin:"https://invalid.example",expected:403});console.log("PASS exact-origin CORS");
const state=await request("/v1/status");assert.equal(state.data.network,"mainnet-beta");console.log("PASS status; trading permitted for runner:",state.data.canTrade);
await request("/v1/receipts",{expected:401});console.log("PASS anonymous private-route refusal");
const key=await webcrypto.subtle.generateKey("Ed25519",true,["sign","verify"]);
const wallet=base58(new Uint8Array(await webcrypto.subtle.exportKey("raw",key.publicKey)));
const challenge=(await request("/v1/auth/challenge",{method:"POST",body:{wallet}})).data;
assert.ok(challenge.message.includes(wallet));assert.ok(challenge.message.includes(origin));
await request("/v1/auth/verify",{method:"POST",body:{id:challenge.id,signature:Buffer.alloc(64).toString("base64")},expected:401});console.log("PASS invalid signature rejected");
const signature=Buffer.from(await webcrypto.subtle.sign("Ed25519",key.privateKey,new TextEncoder().encode(challenge.message))).toString("base64");
const session=(await request("/v1/auth/verify",{method:"POST",body:{id:challenge.id,signature}})).data;
assert.equal(session.wallet,wallet);assert.match(session.token,/^[a-f0-9]{64}$/);
try{
  await request("/v1/auth/verify",{method:"POST",body:{id:challenge.id,signature},expected:401});
  assert.deepEqual((await request("/v1/receipts",{token:session.token})).data.receipts,[]);
  await request("/v1/editions/00000000000000000000000000000000/mine",{token:session.token,expected:404});
  console.log("PASS signed session, replay rejection, authenticated D1 query and missing-edition recovery");
  if(!health.data.providerKeyConfigured){await request("/v1/markets?category=all",{expected:503});console.log("PASS no-key fail-closed; live Jupiter data NOT VERIFIED");}else{const m=await request("/v1/markets?category=all");assert.ok(Array.isArray(m.data.markets));assert.ok(m.data.markets.length>0,"No actual live markets returned");console.log("PASS live market discovery",m.data.markets.length);}
  if(!state.data.canTrade){await request("/v1/trade/prepare",{method:"POST",token:session.token,body:{action:"buy"},expected:403});console.log("PASS location/config trading gate");}
}finally{await request("/v1/auth/logout",{method:"POST",token:session.token,body:{}});}
await request("/v1/receipts",{token:session.token,expected:401});console.log("PASS session revoked; no funds used, no trades submitted");
