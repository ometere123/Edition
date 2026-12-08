"use client";
import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {api,categories,cents} from "../../lib/api";
import {useWallet,WalletGate} from "../../lib/wallet";
import {MarketSearch,PageIntro} from "../../components/common";
function rebalance(a){return a.map((l,i)=>({...l,weight:i===a.length-1?100-Math.floor(100/a.length)*(a.length-1):Math.floor(100/a.length)}));}
export default function Page(){const w=useWallet(),router=useRouter();const [title,setTitle]=useState(""),[deck,setDeck]=useState(""),[category,setCategory]=useState("crypto"),[legs,setLegs]=useState([]),[sources,setSources]=useState([]),[busy,setBusy]=useState(false),[error,setError]=useState("");const [draftReady,setDraftReady]=useState(false);const [draftNotice,setDraftNotice]=useState("");const total=legs.reduce((s,l)=>s+l.weight,0);
 useEffect(()=>{
  try{
    const value=JSON.parse(sessionStorage.getItem("edition:studio-draft")||"null");
    if(value){setTitle(value.title);setDeck(value.deck);setCategory(value.category);setLegs(value.legs);setSources(value.sources);setDraftNotice("Draft restored in this tab.");}
  }catch{}
  setDraftReady(true);
 },[]);
 useEffect(()=>{
  if(!draftReady)return;
  try{sessionStorage.setItem("edition:studio-draft",JSON.stringify({title,deck,category,legs,sources}));}catch{}
 },[draftReady,title,deck,category,legs,sources]);
 function add(m){setLegs(old=>old.length>=5||old.some(l=>l.market.id===m.id)?old:rebalance([...old,{market:m,probability:50,side:"yes",weight:1,note:""}]));}
 function update(i,p){setLegs(old=>old.map((l,j)=>i===j?{...l,...p}:l));}
 function remove(i){setLegs(old=>rebalance(old.filter((_,j)=>j!==i)));}
 async function publish(e){e.preventDefault();if(busy||!w.session)return;setBusy(true);setError("");try{const ed=await api("/v1/editions",{token:w.session.token,method:"POST",body:{title,deck,category,questions:legs.map(l=>({marketId:l.market.id,probability:l.probability,side:l.side,weight:l.weight,note:l.note})),sources}});try{sessionStorage.removeItem("edition:studio-draft");}catch{}router.push("/edition/"+ed.id);}catch(e){setError(e.message)}finally{setBusy(false)}}
 return <div className="shell page"><PageIntro eyebrow="THE CREATOR STUDIO" title="Publish a worldview." description="Two to five existing markets. A clear argument. Your own probability calls. No market creation, liquidity deposit or trading required."/>
 <div className="split"><section><h2>Choose existing markets.</h2><MarketSearch onSelect={add} selected={legs.map(l=>l.market.id)}/>{legs.length===5&&<p className="notice">Five markets selected. Remove one to add another.</p>}</section>
 <form onSubmit={publish} className="card stack"><div><h2>Make the argument.</h2>{draftNotice&&<p role="status" className="muted">{draftNotice}</p>}</div>
 <div><label htmlFor="title">Headline</label><input id="title" required minLength={5} maxLength={100} value={title} onChange={e=>setTitle(e.target.value)} placeholder="What's the story?"/></div>
 <div><label htmlFor="deck">The thesis and context</label><textarea id="deck" required minLength={20} maxLength={1600} rows={5} value={deck} onChange={e=>setDeck(e.target.value)} placeholder="What do you believe, and why?"/></div>
 <div><label htmlFor="category">Category</label><select id="category" value={category} onChange={e=>setCategory(e.target.value)}>{categories.filter(c=>c!=="all").map(c=><option key={c}>{c}</option>)}</select></div>
 <h3>Questions ({legs.length}/5)</h3>{legs.length===0&&<p className="empty">Add real markets from the selection panel.</p>}
 {legs.map((l,i)=><div className="card" key={l.market.id}><div className="section-head"><strong>{i+1}. {l.market.title}</strong><button type="button" className="pill" onClick={()=>remove(i)}>Remove</button></div>{l.market.eventTitle&&l.market.eventTitle!==l.market.title&&<p className="market-context">{l.market.eventTitle}</p>}<small>YES ask {cents(l.market.prices.yes)} · NO ask {cents(l.market.prices.no)}</small><div className="field"><label htmlFor={"forecast-"+i}>Your YES probability: {l.probability}%</label><input type="range" id={"forecast-"+i} min="0" max="100" value={l.probability} onChange={e=>update(i,{probability:Number(e.target.value)})}/></div><div className="allocation" style={{gridTemplateColumns:"1fr 1fr"}}><div><label htmlFor={"direction-"+i}>Thesis direction</label><select id={"direction-"+i} value={l.side} onChange={e=>update(i,{side:e.target.value})}><option value="yes">YES</option><option value="no">NO</option></select></div><div><label htmlFor={"allocation-"+i}>Illustrative weight %</label><input id={"allocation-"+i} type="number" min="1" max="100" required value={l.weight||""} onChange={e=>update(i,{weight:Number(e.target.value)})}/></div></div><label htmlFor={"note-"+i}>Why this question?</label><textarea id={"note-"+i} rows={3} maxLength={1000} value={l.note} onChange={e=>update(i,{note:e.target.value})}/></div>)}
 <p className={total===100?"muted":"notice"}>Allocation: {total}% / 100%. These weights are illustrative, not trading orders.</p>
 <div className="section-head"><h3>Sources</h3><button type="button" className="pill" disabled={sources.length>=5} onClick={()=>setSources(s=>[...s,{label:"",url:""}])}>Add source +</button></div>
 {sources.map((s,i)=><div className="stack" key={i}><label htmlFor={"source-label-"+i}>Source label</label><input id={"source-label-"+i} maxLength={100} required value={s.label} onChange={e=>setSources(a=>a.map((v,j)=>i===j?{...v,label:e.target.value}:v))}/><label htmlFor={"source-url-"+i}>HTTPS URL</label><input id={"source-url-"+i} type="url" maxLength={1000} required value={s.url} onChange={e=>setSources(a=>a.map((v,j)=>i===j?{...v,url:e.target.value}:v))}/><button type="button" className="pill" onClick={()=>setSources(a=>a.filter((_,j)=>i!==j))}>Remove source</button></div>)}
 <p className="notice">Publishing snapshots the current market data and locks the original thesis. It is public and attributed to your wallet. It does not move funds.</p><WalletGate reason="Verify ownership to publish."><button type="submit" className="button accent" disabled={busy||legs.length<2||total!==100}>{busy?"Publishing…":"Publish immutable edition →"}</button></WalletGate>{error&&<p role="alert" className="error">{error}</p>}</form></div></div>;
}
