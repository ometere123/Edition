export function fail(message, status=400, code="invalid_request"){throw Object.assign(new Error(message),{status,code});}

export function asText(v,max,min=1){if(typeof v!=="string")fail("Expected text.");const s=v.trim();if(s.length<min||s.length>max)fail("Text length is outside the permitted range.");return s;}

export function marketId(v){const s=asText(v,180);if(!/^[A-Za-z0-9_.:-]+$/.test(s))fail("Invalid market identifier.");return s;}

export function decode58(str){if(typeof str!=="string"||str.length<1||str.length>100)fail("Invalid base58.");const alphabet="123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";let x=0n;for(const c of str){let i=alphabet.indexOf(c);if(i<0)fail("Invalid base58.");x=x*58n+BigInt(i);}let a=[];while(x){a.unshift(Number(x&255n));x>>=8n;}for(let i=0;i<str.length&&str[i]==="1";i++)a.unshift(0);return Uint8Array.from(a);}

export function encode58(bytes) {
  const alphabet = "123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz";
  let value = 0n;
  for (const byte of bytes) value = value * 256n + BigInt(byte);
  let result = "";
  while (value) {
    result = alphabet[Number(value % 58n)] + result;
    value /= 58n;
  }
  for (const byte of bytes) {
    if (byte !== 0) break;
    result = "1" + result;
  }
  return result;
}

export function address(v){if(typeof v!=="string"||v.length<32||v.length>44||decode58(v).length!==32)fail("Invalid Solana public key.");return v;}

function safeAddress(value){try{return address(value);}catch{return null;}}

export function micros(v,{min=0,max=Number.MAX_SAFE_INTEGER}={}){if((typeof v!=="number"&&typeof v!=="string")||!/^\d+$/.test(String(v)))return null;let n=Number(v);return Number.isSafeInteger(n)&&n>=min&&n<=max?n:null;}

export function unixMs(v){if(typeof v==="number"&&Number.isFinite(v)&&v>0)return v<1e12?v*1000:v;if(typeof v==="string"&&v){if(/^\d+$/.test(v))return unixMs(Number(v));let t=Date.parse(v);if(Number.isFinite(t))return t;}return null;}

export function safeUrl(v){try{const u=new URL(v);return u.protocol==="https:"&&!u.username&&!u.password&&u.href.length<=1000?u.href:null;}catch{return null;}}

export function normalizeMarket(m,e={},observedAt=Date.now()){if(!m||typeof m!=="object"||typeof m.marketId!=="string")return null;try{marketId(m.marketId)}catch{return null}const meta=m.metadata||{}, p=m.pricing||{};const result=m.result??meta.result??null;const status=m.status??meta.status??"unknown";let closeAt=unixMs(m.closeTime??meta.closeTime??e.metadata?.closeTime);return {id:m.marketId,eventId:String(m.eventId??e.eventId??""),title:String(m.title??meta.title??e.metadata?.title??"Untitled market").slice(0,350),eventTitle:String(e.metadata?.title??m.eventMetadata?.title??"").slice(0,350),category:String(e.category??m.category??"other"),provider:String(m.provider??e.provider??"unknown").toLowerCase(),status,result:result==="yes"||result==="no"?result:null,resultPubkey:safeAddress(m.marketResultPubkey),conditionId:/^0x[0-9a-fA-F]{64}$/.test(m.conditionId)?m.conditionId.toLowerCase():null,tokenIds:Array.isArray(m.clobTokenIds)?m.clobTokenIds.filter(t=>typeof t==="string"&&/^\d{1,80}$/.test(t)).slice(0,2):[],closeAt,openAt:unixMs(m.openTime??meta.openTime),tradable:m.tradable!==false&&status==="open"&&closeAt!==null&&closeAt>observedAt&&!result,prices:{yes:micros(p.buyYesPriceUsd,{min:1,max:999999}),no:micros(p.buyNoPriceUsd,{min:1,max:999999}),sellYes:micros(p.sellYesPriceUsd,{min:0,max:1000000}),sellNo:micros(p.sellNoPriceUsd,{min:0,max:1000000})},rules:String(m.rulesPrimary??meta.rulesPrimary??"").slice(0,12000),secondaryRules:String(m.rulesSecondary??meta.rulesSecondary??"").slice(0,12000),fetchedAt:observedAt};}

export function openMarket(m,now=Date.now()){return Boolean(m&&m.tradable&&m.status==="open"&&!m.result&&Number.isFinite(m.closeAt)&&m.closeAt>now);}

export function usdToMicros(v){const s=String(v);if(!/^\d{1,6}(?:\.\d{1,6})?$/.test(s))fail("Enter a positive USD amount with at most six decimals.");const [w,f=""]=s.split(".");return Number(w)*1000000+Number(f.padEnd(6,"0"));}

export function brier(probability,result){if(!Number.isInteger(probability)||probability<0||probability>100||!(result==="yes"||result==="no"))return null;const n=probability-(result==="yes"?100:0);return n*n/10000;}

export function validateThesis(legs){if(!Array.isArray(legs)||legs.length<2||legs.length>5)fail("An edition needs two to five distinct markets.");let seen=new Set(),total=0;const clean=legs.map(l=>{const id=marketId(l.marketId);if(seen.has(id))fail("Duplicate markets are not allowed.");seen.add(id);if(!Number.isInteger(l.probability)||l.probability<0||l.probability>100)fail("Probability must be 0–100.");if(l.side!=="yes"&&l.side!=="no")fail("Choose YES or NO.");if(!Number.isInteger(l.weight)||l.weight<1||l.weight>100)fail("Weights must be positive whole percentages.");total+=l.weight;return {marketId:id,probability:l.probability,side:l.side,weight:l.weight,note:asText(l.note??"",1000,0)};});if(total!==100)fail("Allocation weights must total 100%.");return clean;}

export function allocate(totalMicros,legs){if(!Number.isSafeInteger(totalMicros)||totalMicros<0||totalMicros>1000000000)fail("Unsupported budget.");if(!Array.isArray(legs)||legs.length<1||legs.length>5||legs.some(l=>!Number.isInteger(l.weight)||l.weight<1)||legs.reduce((s,l)=>s+l.weight,0)!==100)fail("Invalid allocation weights.");let assigned=0;return legs.map((l,i)=>{const amount=i===legs.length-1?totalMicros-assigned:Math.floor(totalMicros*l.weight/100);assigned+=amount;return amount;});}

export function scenarioTable(legs){if(!Array.isArray(legs)||legs.length<1||legs.length>5||legs.some(l=>!Number.isSafeInteger(l.amount)||l.amount<0||l.amount>1e9||!Number.isInteger(l.price)||l.price<=0||l.price>=1000000||!["yes","no"].includes(l.side)))return null;const cost=legs.reduce((s,l)=>s+l.amount,0);const payouts=legs.map(l=>Number(BigInt(l.amount)*1000000n/BigInt(l.price)));let rows=[];for(let i=0;i<2**legs.length;i++){let yes=legs.map((_,j)=>Boolean(i&(1<<j)));let payout=payouts.reduce((s,p,j)=>s+(yes[j]===(legs[j].side==="yes")?p:0),0);rows.push({outcomes:yes.map(v=>v?"YES":"NO"),payout,pnl:payout-cost});}return {cost,min:Math.min(...rows.map(r=>r.pnl)),max:Math.max(...rows.map(r=>r.pnl)),rows};}

export function from64(s){if(typeof s!=="string"||s.length>2400||!/^[A-Za-z0-9+/]+={0,2}$/.test(s))fail("Invalid transaction encoding.");try{return Uint8Array.from(atob(s),c=>c.charCodeAt(0));}catch{fail("Invalid transaction encoding.");}}

export function to64(a){return btoa(String.fromCharCode(...a));}

export function equalBytes(a,b){if(a.length!==b.length)return false;let d=0;for(let i=0;i<a.length;i++)d|=a[i]^b[i];return d===0;}

export function readShort(a,offset){let n=0;for(let i=0;i<3;i++){if(offset+i>=a.length)fail("Truncated transaction.");const b=a[offset+i];n|=(b&127)<<(7*i);if(!(b&128)){if((i>0&&b===0)||n>65535)fail("Invalid compact integer.");return {value:n,next:offset+i+1};}}fail("Invalid compact integer.");}

export function wireTransaction(encoded,owner){const bytes=from64(encoded);if(bytes.length>1232)fail("Oversized Solana transaction.");const ns=readShort(bytes,0);if(ns.value<1||ns.value>32)fail("Invalid signature count.");const pos=ns.next+64*ns.value;const message=bytes.slice(pos);let h=0;if(message[0]&128){if(message[0]!==128)fail("Unsupported transaction version.");h=1;}if(message.length<h+4||message[h]!==ns.value)fail("Malformed transaction message.");const count=readShort(message,h+3);if(count.value<ns.value||count.next+count.value*32+32>message.length)fail("Malformed account list.");const key=decode58(address(owner));let index=-1;for(let i=0;i<ns.value;i++)if(equalBytes(key,message.slice(count.next+32*i,count.next+32*(i+1))))index=i;if(index<0)fail("Wallet is not a required signer.");return {bytes,message,signature:bytes.slice(ns.next+index*64,ns.next+(index+1)*64),signatureOffset:ns.next,count:ns.value,index,blockhash:encode58(message.slice(count.next+count.value*32,count.next+count.value*32+32))};}

export async function verifyEd25519(owner,message,signature){if(signature.length!==64)return false;try{const key=await crypto.subtle.importKey("raw",decode58(address(owner)),{name:"Ed25519"},false,["verify"]);return await crypto.subtle.verify("Ed25519",key,signature,message);}catch{return false;}}

export async function checkSignedTransaction(unsigned,signed,owner){const a=wireTransaction(unsigned,owner),b=wireTransaction(signed,owner);if(!equalBytes(a.message,b.message)||a.count!==b.count)fail("Wallet returned a modified transaction.");for(let i=0;i<a.count;i++){const sig=a.bytes.slice(a.signatureOffset+i*64,a.signatureOffset+(i+1)*64);if(i!==a.index&&!equalBytes(sig,b.bytes.slice(b.signatureOffset+i*64,b.signatureOffset+(i+1)*64)))fail("Existing transaction signature was changed.");}if(!await verifyEd25519(owner,b.message,b.signature))fail("Wallet transaction signature is invalid.",403,"bad_signature");return true;}

export function allowedTrade(enabled,countries,country){return enabled==="true"&&typeof country==="string"&&/^[A-Z]{2}$/.test(country)&&!["US","KR","AU"].includes(country)&&String(countries??"").split(",").map(x=>x.trim().toUpperCase()).includes(country);}
