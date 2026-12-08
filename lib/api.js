export const API=(process.env.NEXT_PUBLIC_EDITION_API||"https://edition-api.delealufejoel.workers.dev").replace(/\/$/,"");
export async function api(path,{token,method="GET",body,signal}={}){
  let res;
  try{res=await fetch(API+path,{method,headers:{...(body!==undefined?{"Content-Type":"application/json"}:{}),...(token?{Authorization:"Bearer "+token}:{})},body:body===undefined?undefined:JSON.stringify(body),cache:"no-store",signal});}catch(e){if(e.name==="AbortError")throw e;throw new Error("Edition's data service could not be reached. Check your connection and try again.");}
  let j;try{j=await res.json()}catch{throw new Error("Unexpected data service response.");}
  if(!res.ok)throw Object.assign(new Error(j.error?.message||"Request failed."),{code:j.error?.code,status:res.status,details:j.error?.details});
  return j;
}
export const short=a=>a?String(a).slice(0,5)+"…"+String(a).slice(-4):"—";
export const usd=n=>n===null||n===undefined||n===""||!Number.isFinite(Number(n))?"Unavailable":new Intl.NumberFormat("en-US",{style:"currency",currency:"USD",maximumFractionDigits:2}).format(Number(n)/1e6);
export const cents=n=>n===null||n===undefined||!Number.isFinite(Number(n))?"—":(Number(n)/10000).toLocaleString("en-US",{maximumFractionDigits:2})+"¢";
export const date=n=>n?new Date(n).toLocaleDateString("en-US",{month:"short",day:"numeric",year:"numeric"}):"Unknown";
export const categories=["all","crypto","sports","politics","economics","culture","tech","esports","other"];
export const b64=a=>btoa(Array.from(a,x=>String.fromCharCode(x)).join(""));
export const un64=s=>Uint8Array.from(atob(s),c=>c.charCodeAt(0));
