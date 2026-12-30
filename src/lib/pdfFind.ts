import type {PDFDocumentProxy} from 'pdfjs-dist';
export type PageHit={page:number;excerpt:string};
const clean=(s:string)=>s.normalize('NFKC').replace(/\s+/g,' ').trim();
export async function findPages(doc:Pick<PDFDocumentProxy,'numPages'|'getPage'>,input:string,signal:AbortSignal,
  onHits:(hits:PageHit[],page:number)=>void){
  const term=clean(input).toLowerCase();
  if(!term)return;
  const hits:PageHit[]=[];
  let readable=false;
  for(let page=1;page<=doc.numPages;page++){
    if(signal.aborted)return;
    const pdfPage=await doc.getPage(page);
    if(signal.aborted)return;
    const content=await pdfPage.getTextContent();
    if(signal.aborted)return;
    const text=clean(content.items.map(item=>'str' in item?item.str+(item.hasEOL?' ':''):'').join(' '));
    if(text)readable=true;
    const index=text.toLowerCase().indexOf(term);
    if(index!==-1)hits.push({page,excerpt:(index>30?'…':'')+text.slice(Math.max(0,index-30),index+70)});
    if(page===doc.numPages||hits.length===1&&index!==-1||page%10===0)onHits(hits.slice(),page);
    if(page%8===0)await new Promise(resolve=>setTimeout(resolve,0));
  }
  return readable;
}
