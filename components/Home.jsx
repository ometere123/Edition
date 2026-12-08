"use client";
import Link from "next/link";
import {useState} from "react";
import {date} from "../lib/api";
import {EditionCard, LoadState, MarketCard, useResource} from "./common";
import {Trade} from "./Trade";

export default function Home(){
  const [revision,setRevision]=useState(0),[trade,setTrade]=useState(null);
  const editions=useResource("/v1/editions",null,revision);
  const markets=useResource("/v1/markets?category=all",null,revision);
  const featured=editions.data?.editions[0];
  const latest=editions.data?.editions.slice(1,7)??[];
  const refresh=()=>setRevision(previous=>previous+1);
  return <div className="shell">
    <section className="hero editorial-hero">
      <div>
        <p className="eyebrow hero-label">The prediction market journal</p>
        <h1>Trade your<br/><em>worldview.</em></h1>
        <p className="lede">Read an argument about what comes next. Make your own probability calls, then compare them with its author and live markets.</p>
        <div className="actions">
          <Link className="button accent" href={featured?"/edition/"+featured.id:"/preview"}>Take a forecast challenge <span aria-hidden="true">→</span></Link>
          <Link className="button secondary" href="/markets">Browse markets</Link>
        </div>
        <p className="hero-footnote">Free to read and forecast. No wallet needed to explore.</p>
      </div>
      <Link href={featured?"/edition/"+featured.id:"/preview"} className="cover editorial-cover">
        <div className="cover-art" aria-hidden="true"><i/><i/><i/><i/></div>
        <div className="cover-top">
          <p className="eyebrow">{featured?"Featured edition · "+featured.category:"Interactive preview"}</p>
          <h2>{featured?.title??"How do you see tomorrow?"}</h2>
          {featured&&<p className="cover-deck">{featured.deck}</p>}
        </div>
        <div className="cover-bottom">
          <span>{featured?featured.questions.length+" questions · "+date(featured.created):"3 questions · fictional example"}</span>
          <span className="cover-link">{featured?"Read the edition":"Open preview"} →</span>
        </div>
      </Link>
    </section>
    <section className="section editions-section">
      <div className="section-head"><h2>{featured?"More from Edition":"Published editions"}</h2><Link href="/publish">Publish yours →</Link></div>
      <LoadState state={editions} onRetry={refresh}>
        <div className="grid">{latest.map(edition=><EditionCard key={edition.id} edition={edition}/>)}
          <Link href="/preview" className="card edition-card"><div><span className="chip">Interactive preview</span></div><h3>The match through three lenses.</h3><p className="muted">Try the full forecast and scenario flow with a fictional match.</p><div className="meta"><small>3 questions</small><span aria-hidden="true">→</span></div></Link>
          {!featured&&<Link href="/publish" className="card edition-card"><div><span className="chip">Creator studio</span></div><h3>Write the first edition.</h3><p className="muted">Put two to five real markets in conversation and publish your own forecasts.</p><div className="meta"><small>Free to publish</small><span aria-hidden="true">→</span></div></Link>}
        </div>
      </LoadState>
    </section>
    <section className="section">
      <div className="section-head"><h2>Markets to watch</h2><Link href="/markets">All markets →</Link></div>
      <LoadState state={markets} onRetry={refresh}>
        {markets.data&&(markets.data.markets.length?<div className="grid">{markets.data.markets.slice(0,6).map(market=><MarketCard key={market.id} market={market} onTrade={(selected,side)=>setTrade({action:"buy",market:selected,side})}/>)}</div>:<p className="empty">Jupiter returned no open markets. Try another category in Markets.</p>)}
      </LoadState>
    </section>
    {trade&&<Trade request={trade} onClose={()=>setTrade(null)}/>}
  </div>;
}
