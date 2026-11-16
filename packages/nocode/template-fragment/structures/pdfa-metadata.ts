import { escapeXmlText as xml, normalizeXmlText } from './xml-text.ts';

/** PDF/A-2b archival metadata and device RGB output intent. Fonts must be embedded by the caller. */
export function applyArchiveProfile(document: any, pdf: any, profile: Uint8Array, title: string) {
  if (profile.length < 128 || new TextDecoder('ascii').decode(profile.slice(36,40)) !== 'acsp') throw new Error('PDF_ARCHIVE_PROFILE_INVALID');
  title = normalizeXmlText(title);
  const { PDFName, PDFString, PDFHexString } = pdf;
  const producer='dajgo-nocode';
  const now=new Date();
  document.setTitle(title);document.setProducer(producer);document.setCreator(producer);
  document.setCreationDate(now);document.setModificationDate(now);
  const stream=document.context.stream(profile,{N:3,Alternate:PDFName.of('DeviceRGB')});
  const outputIntent=document.context.obj({Type:'OutputIntent',S:'GTS_PDFA1',OutputConditionIdentifier:PDFString.of('sRGB'),RegistryName:PDFString.of('http://www.color.org'),Info:PDFString.of('sRGB'),DestOutputProfile:document.context.register(stream)});
  document.catalog.set(PDFName.of('OutputIntents'),document.context.obj([document.context.register(outputIntent)]));
  const metadata=`<?xpacket begin="\ufeff" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"><rdf:Description rdf:about="" xmlns:pdfaid="http://www.aiim.org/pdfa/ns/id/" pdfaid:part="2" pdfaid:conformance="B"/><rdf:Description rdf:about="" xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title><rdf:Alt><rdf:li xml:lang="x-default">${xml(title)}</rdf:li></rdf:Alt></dc:title></rdf:Description><rdf:Description rdf:about="" xmlns:pdf="http://ns.adobe.com/pdf/1.3/" pdf:Producer="${producer}"/><rdf:Description rdf:about="" xmlns:xmp="http://ns.adobe.com/xap/1.0/" xmp:CreatorTool="${producer}" xmp:CreateDate="${now.toISOString()}" xmp:ModifyDate="${now.toISOString()}"/></rdf:RDF></x:xmpmeta><?xpacket end="w"?>`;
  const metadataStream=document.context.stream(new TextEncoder().encode(metadata),{Type:PDFName.of('Metadata'),Subtype:PDFName.of('XML')});
  document.catalog.set(PDFName.of('Metadata'),document.context.register(metadataStream));
  const id=crypto.randomUUID().replaceAll('-','');
  document.context.trailerInfo.ID=document.context.obj([PDFHexString.of(id),PDFHexString.of(id)]);
}
