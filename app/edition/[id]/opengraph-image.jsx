import {ImageResponse} from "next/og";
import {editionSnapshot} from "../../../lib/edition-server";

export const size={width:1200,height:630};
export const contentType="image/png";
export const alt="Edition publication cover";

export default async function Image({params}){
  const {id}=await params;
  const {edition,status}=await editionSnapshot(id);
  if(status===404)return new Response(null,{status});
  const title=edition?.title.slice(0,100)??"Trade your worldview.";
  const deck=edition?.deck.slice(0,165)??"Read a perspective. Make your own call.";
  return new ImageResponse(
    <div style={{background:"#1a3b31",color:"#f7f6ed",width:"100%",height:"100%",padding:66,display:"flex",flexDirection:"column",justifyContent:"space-between"}}>
      <div style={{fontSize:34,letterSpacing:3,color:"#d6edbd",display:"flex"}}>EDITION{edition?" / "+edition.category.toUpperCase():""}</div>
      <div style={{display:"flex",flexDirection:"column",gap:18}}>
        <div style={{fontSize:title.length>65?52:67,lineHeight:1.04,fontWeight:700}}>{title}</div>
        <div style={{fontSize:29,lineHeight:1.3,color:"#e2eadb",display:"flex"}}>{deck}{edition?.deck.length>165?"…":""}</div>
      </div>
      <div style={{fontSize:25,display:"flex",color:"#d6edbd"}}>{edition?edition.questions.length+" forecasts · Compare with live markets":"Make an independent forecast"}</div>
    </div>,size
  );
}
