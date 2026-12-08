"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {api,cents,date,short,usd,categories} from "../lib/api";
export function useResource(path,token,revision=0){
  const key=JSON.stringify([path,token??null,revision]);
  const pending={data:null,error:"",loading:Boolean(path)};
  const [result,setResult]=useState(null);
  useEffect(()=>{
    if(!path)return;
    const controller=new AbortController();
    api(path,{token,signal:controller.signal})
      .then(data=>setResult({key,data,error:"",loading:false}))
      .catch(error=>{if(!controller.signal.aborted)setResult({key,data:null,error:error.message,loading:false});});
    return ()=>controller.abort();
  },[key,path,token]);
  return result?.key===key?result:pending;
}
export function LoadState({state,children,empty="Nothing to show yet.",onRetry}){if(state.loading)return <div className="loading" role="status" aria-label="Loading data"/>;if(state.error)return <div className="error" role="alert"><strong>Data unavailable</strong><p>{state.error}</p>{onRetry&&<button className="button secondary small" onClick={onRetry}>Try again</button>}</div>;return state.data?children:<p className="empty">{empty}</p>;}
export function Odds({market}){const y=market?.prices?.yes,n=market?.prices?.no;return <><div className="odds"><span className="yes">YES <strong>{cents(y)}</strong></span><span className="no">NO <strong>{cents(n)}</strong></span></div>{y!=null&&n!=null&&y+n>0&&<div className="oddsbar" aria-hidden="true"><i style={{width:(100*y/(y+n))+"%"}}/></div>}<small>Indicative buy prices, not guaranteed fills.</small></>}
export function MarketCard({market,onTrade,onSelect,selected=false}){return <article className="card market-card"><div className="meta"><span className="chip neutral">{market.category}</span> · {date(market.closeAt)}</div><h3>{market.title}</h3>{market.eventTitle&&market.eventTitle!==market.title&&<p className="market-context">{market.eventTitle}</p>}<Odds market={market}/><div className="meta">{market.status} · {market.provider}</div><div className="actions">{onSelect?<button className="button secondary small" disabled={selected||!market.tradable} onClick={()=>onSelect(market)}>{selected?"Added":"Add to edition +"}</button>:<><button className="button small accent" disabled={!market.tradable||market.prices.yes==null} onClick={()=>onTrade(market,"yes")}>Review YES</button><button className="button small secondary" disabled={!market.tradable||market.prices.no==null} onClick={()=>onTrade(market,"no")}>Review NO</button></>}</div>{market.rules&&<details><summary>Resolution rules</summary><p className="rules">{market.rules}</p></details>}</article>}
export function EditionCard({edition:e}){return <Link className="card edition-card" href={"/edition/"+e.id}><div><span className="chip">{e.category}</span></div><h3>{e.title}</h3><p className="muted">{e.deck.length>160?e.deck.slice(0,160)+"…":e.deck}</p><div className="meta"><small>{e.questions.length} questions · {short(e.owner)}</small><span aria-hidden="true">→</span></div></Link>}
export function MarketSearch({onTrade,onSelect,selected=[]}){
  const [category,setCategory]=useState("all"),[input,setInput]=useState(""),[q,setQ]=useState("");
  const [page,setPage]=useState(0),[revision,setRevision]=useState(0);
  const path="/v1/markets?"+new URLSearchParams({category,q,page:String(page)});
  const state=useResource(path,null,revision);
  const data=state.data;
  return <section>
    <form className="search" onSubmit={event=>{event.preventDefault();setPage(0);setQ(input.trim());}}>
      <label htmlFor="market-search" className="visually-hidden">Search markets</label>
      <input id="market-search" value={input} placeholder="Search events, teams, assets…" maxLength={100} onChange={event=>setInput(event.target.value)}/>
      <button className="button">Search</button>
    </form>
    <div className="pill-row" aria-label="Market categories">
      {categories.filter(c=>c!=="other").map(c=><button key={c} className={"pill "+(c===category&&!q?"active":"")} aria-pressed={c===category&&!q} onClick={()=>{setCategory(c);setQ("");setInput("");setPage(0);}}>{c}</button>)}
    </div>
    <LoadState state={state} onRetry={()=>setRevision(x=>x+1)}>
      {data&&<>
        <p className="muted">Jupiter Prediction · {data.markets.length} markets on this page</p>
        {data.incomplete&&<p className="notice">Some events are temporarily unavailable. <button className="pill" onClick={()=>setRevision(x=>x+1)}>Retry</button></p>}
        {data.markets.length?<div className="grid">{data.markets.map(m=><MarketCard key={m.id} market={m} onTrade={onTrade} onSelect={onSelect} selected={selected.includes(m.id)}/>)}</div>:<p className="empty">No open markets on this page. {data.hasMore?"Try the next page.":"Try another search."}</p>}
        {(page>0||data.hasMore)&&<div className="actions market-pagination">
          <button className="button secondary small" disabled={page===0} onClick={()=>setPage(page-1)}>Previous</button>
          <span>Page {page+1}</span>
          <button className="button secondary small" disabled={!data.hasMore} onClick={()=>setPage(page+1)}>Next</button>
        </div>}
      </>}
    </LoadState>
  </section>;
}
export function PageIntro({eyebrow,title,description}){return <div className="page-intro"><p className="eyebrow">{eyebrow}</p><h1>{title}</h1><p className="lede">{description}</p></div>}
