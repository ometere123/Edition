"use client";
import {useState} from "react";
import {MarketSearch,PageIntro} from "../../components/common";
import {Trade} from "../../components/Trade";
export default function Page(){const [trade,setTrade]=useState(null);return <div className="shell page"><PageIntro eyebrow="THE MARKET DESK" title="Explore the questions." description="Browse actual prediction markets from Jupiter. Review the rules and the current buy price before making a decision."/><MarketSearch onTrade={(market,side)=>setTrade({action:"buy",market,side})}/>{trade&&<Trade request={trade} onClose={()=>setTrade(null)}/>}</div>}
