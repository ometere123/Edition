import {notFound} from "next/navigation";
import {EditionReader} from "../../../components/EditionReader";
import {editionSnapshot} from "../../../lib/edition-server";

export async function generateMetadata({params}){
  const {id}=await params;
  const {edition,status}=await editionSnapshot(id);
  if(!edition)return {title:status===404?"Edition not found":"Read an edition"};
  return {
    title:edition.title,description:edition.deck,
    alternates:{canonical:"/edition/"+id},
    openGraph:{title:edition.title,description:edition.deck,type:"article",url:"/edition/"+id,publishedTime:new Date(edition.created).toISOString()},
    twitter:{card:"summary_large_image",title:edition.title,description:edition.deck}
  };
}

export default async function Page({params,searchParams}){
  const {id}=await params;
  const {status,edition}=await editionSnapshot(id);
  if(status===404)notFound();
  return <EditionReader id={id} snapshot={edition} showThesis={(await searchParams).view==="thesis"}/>;
}
