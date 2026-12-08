import {EditionReader} from "../../../components/EditionReader";
import {API} from "../../../lib/api";
import {notFound} from "next/navigation";
export async function generateMetadata({params}){const {id}=await params;if(!/^[a-f0-9]{32}$/.test(id))return {title:"Edition not found"};try{const r=await fetch(API+"/v1/editions/"+id,{next:{revalidate:60},signal:AbortSignal.timeout(5000)});if(r.ok){const d=await r.json();return {title:d.title,description:d.deck,openGraph:{title:d.title,description:d.deck,type:"article"}};}}catch{}return {title:"Read an edition"};}
export default async function Page({params}){const {id}=await params;if(!/^[a-f0-9]{32}$/.test(id))notFound();return <EditionReader id={id}/>;}
